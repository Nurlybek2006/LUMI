const fs = require('node:fs/promises');
const path = require('node:path');
const { withAppBuildGradle, withAndroidManifest, withDangerousMod } = require('@expo/config-plugins');
const releaseBlockedPermissions = require('./androidReleasePermissions');

const BASE_APPLICATION_ID = 'app.lumi.journal';
const DEV_SCHEME = 'lumi-dev';
const DEV_EXPO_SCHEME = 'exp+lumi-personal-universe-dev';
const RELEASE_SCHEME = 'lumi';
const RELEASE_EXPO_SCHEME = 'exp+lumi-personal-universe';

const DEBUG_CONFIG = `        // LUMI development variant: separate install, debug signing, and links.
        applicationIdSuffix ".dev"
        resValue "string", "app_name", "LUMI Dev"
`;

const RELEASE_CONFIG = '        // Keep Preview and Release identity unchanged.\n';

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
  const defaultConfigApplicationId = /(defaultConfig\s*\{[\s\S]*?applicationId\s+)["'][^"']+["']/;
  if (!defaultConfigApplicationId.test(source)) {
    throw new Error('Could not find defaultConfig.applicationId in android/app/build.gradle');
  }
  // Expo prebuild writes android.package into defaultConfig. Keep the native
  // base ID stable and let only the debug build type add the .dev suffix.
  source = source.replace(defaultConfigApplicationId, `$1"${BASE_APPLICATION_ID}"`);
  source = addToBuildType(source, 'debug', DEBUG_CONFIG);
  source = addToBuildType(source, 'release', RELEASE_CONFIG);
  // EAS injects its configured signing credentials separately. A direct
  // Gradle release build must stay unsigned without an authorized key.
  source = source.replace(
    /(\brelease\s*\{[^{}]*?)^[ \t]*signingConfig\s+signingConfigs\.debug[ \t]*\r?\n/m,
    '$1',
  );
  modConfig.modResults.contents = source;
  return modConfig;
});

const withDevelopmentDeepLinks = (config) => withAndroidManifest(config, (modConfig) => {
  const mainActivity = modConfig.modResults.manifest.application?.[0]?.activity?.find(
    (activity) => activity.$['android:name']?.endsWith('.MainActivity'),
  );
  if (!mainActivity) throw new Error('Could not find MainActivity to configure LUMI Android deep links');

  const isDevelopment = config.scheme === DEV_SCHEME;
  const appScheme = isDevelopment ? DEV_SCHEME : RELEASE_SCHEME;
  const expoScheme = isDevelopment ? DEV_EXPO_SCHEME : RELEASE_EXPO_SCHEME;

  const manifest = modConfig.modResults.manifest;
  const blockedPermissions = new Set(config.android?.blockedPermissions || []);
  const requiredPermissions = new Set([
    'android.permission.RECORD_AUDIO',
    ...(isDevelopment ? ['android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE'] : []),
  ]);
  manifest['uses-permission'] ||= [];

  for (const permissionName of new Set([...blockedPermissions, ...requiredPermissions])) {
    let permission = manifest['uses-permission'].find((entry) => entry.$['android:name'] === permissionName);
    if (!permission) {
      permission = { $: { 'android:name': permissionName } };
      manifest['uses-permission'].push(permission);
    }

    if (requiredPermissions.has(permissionName)) {
      delete permission.$['tools:node'];
    } else {
      permission.$['tools:node'] = 'remove';
    }
  }

  for (const filter of mainActivity['intent-filter'] || []) {
    const actions = filter.action || [];
    if (!actions.some((action) => action.$['android:name'] === 'android.intent.action.VIEW')) continue;
    filter.data = [{ $: { 'android:scheme': appScheme } }, { $: { 'android:scheme': expoScheme } }];
  }

  return modConfig;
});

const withReleaseDeepLinks = (config) => withDangerousMod(config, ['android', async (modConfig) => {
  const androidRoot = modConfig.modRequest.platformProjectRoot;
  const releaseManifest = path.join(androidRoot, 'app', 'src', 'release', 'AndroidManifest.xml');
  const currentScheme = config.scheme === DEV_SCHEME ? DEV_SCHEME : RELEASE_SCHEME;
  const currentExpoScheme = config.scheme === DEV_SCHEME ? DEV_EXPO_SCHEME : RELEASE_EXPO_SCHEME;

  // The main manifest carries the local Dev Client scheme so Expo CLI can
  // discover it. This release overlay removes that filter and installs the
  // production/Preview schemes for release APKs.
  const contents = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">
${releaseBlockedPermissions.map((permission) => `  <uses-permission android:name="${permission}" tools:node="remove" />`).join('\n')}
  <application>
    <activity android:name=".MainActivity">
      <intent-filter tools:node="remove">
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <category android:name="android.intent.category.BROWSABLE" />
        <data android:scheme="${currentScheme}" />
        <data android:scheme="${currentExpoScheme}" />
      </intent-filter>
      <intent-filter>
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <category android:name="android.intent.category.BROWSABLE" />
        <data android:scheme="${RELEASE_SCHEME}" />
        <data android:scheme="${RELEASE_EXPO_SCHEME}" />
      </intent-filter>
    </activity>
  </application>
</manifest>
`;

  await fs.mkdir(path.dirname(releaseManifest), { recursive: true });
  await fs.writeFile(releaseManifest, contents, 'utf8');
  return modConfig;
}]);

module.exports = (config) => withReleaseDeepLinks(withDevelopmentDeepLinks(withDevelopmentBuildTypes(config)));
