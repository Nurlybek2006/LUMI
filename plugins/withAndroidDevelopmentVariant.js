const { withAppBuildGradle, withAndroidManifest } = require('@expo/config-plugins');

const DEBUG_CONFIG = `        // LUMI development variant: separate install, debug signing, and links.
        applicationIdSuffix ".dev"
        resValue "string", "app_name", "LUMI Dev"
        manifestPlaceholders = [lumiScheme: "lumi-dev", expoScheme: "exp+lumi-personal-universe-dev"]
`;

const RELEASE_CONFIG = `        // Keep Preview and Release identity and links unchanged.
        manifestPlaceholders = [lumiScheme: "lumi", expoScheme: "exp+lumi-personal-universe"]
`;

function addToBuildType(source, buildType, config) {
  const marker = buildType === 'debug'
    ? '// LUMI development variant:'
    : '// Keep Preview and Release identity';
  if (source.includes(marker)) return source;

  const buildTypesIndex = source.indexOf('buildTypes {');
  if (buildTypesIndex < 0) throw new Error('Could not find android.buildTypes in android/app/build.gradle');
  const typeIndex = source.indexOf(`${buildType} {`, buildTypesIndex);
  if (typeIndex < 0) throw new Error(`Could not find android.buildTypes.${buildType} in android/app/build.gradle`);

  const openBrace = source.indexOf('{', typeIndex);
  let depth = 1;
  let closeBrace = openBrace + 1;
  while (closeBrace < source.length && depth > 0) {
    if (source[closeBrace] === '{') depth += 1;
    if (source[closeBrace] === '}') depth -= 1;
    closeBrace += 1;
  }
  if (depth !== 0) throw new Error(`Unbalanced ${buildType} block in android/app/build.gradle`);

  return `${source.slice(0, openBrace + 1)}\n${config}${source.slice(openBrace + 1)}`;
}

const withDevelopmentBuildTypes = (config) => withAppBuildGradle(config, (modConfig) => {
  let source = modConfig.modResults.contents;
  source = addToBuildType(source, 'debug', DEBUG_CONFIG);
  source = addToBuildType(source, 'release', RELEASE_CONFIG);
  modConfig.modResults.contents = source;
  return modConfig;
});

const withDevelopmentDeepLinks = (config) => withAndroidManifest(config, (modConfig) => {
  const mainActivity = modConfig.modResults.manifest.application?.[0]?.activity?.find(
    (activity) => activity.$['android:name']?.endsWith('.MainActivity'),
  );
  if (!mainActivity) throw new Error('Could not find MainActivity to configure LUMI Android deep links');

  for (const filter of mainActivity['intent-filter'] || []) {
    const actions = filter.action || [];
    if (!actions.some((action) => action.$['android:name'] === 'android.intent.action.VIEW')) continue;
    for (const data of filter.data || []) {
      if (data.$['android:scheme'] === 'lumi' || data.$['android:scheme'] === 'lumi-dev') {
        data.$['android:scheme'] = '${lumiScheme}';
      } else if (
        data.$['android:scheme'] === 'exp+lumi-personal-universe' ||
        data.$['android:scheme'] === 'exp+lumi-personal-universe-dev'
      ) {
        data.$['android:scheme'] = '${expoScheme}';
      }
    }
  }

  return modConfig;
});

module.exports = (config) => withDevelopmentDeepLinks(withDevelopmentBuildTypes(config));
