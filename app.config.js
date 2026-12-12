const releaseBlockedPermissions = require('./plugins/androidReleasePermissions');

module.exports = ({ config }) => {
  // Local `expo run:android` defaults to the installable Dev variant. EAS
  // profiles set APP_VARIANT explicitly; production builds also run with
  // EAS_BUILD=true, so they retain the production config.
  const isEasBuild = process.env.EAS_BUILD || process.env.EAS_BUILD_PROFILE;
  const variant = process.env.APP_VARIANT || (isEasBuild ? 'production' : 'development');
  const isDevelopment = variant === 'development';
  const permissions = [
    ...(config.android?.permissions || []),
    'android.permission.RECORD_AUDIO',
    ...(isDevelopment ? ['android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE'] : []),
  ];
  return {
    ...config,
    scheme: isDevelopment ? 'lumi-dev' : 'lumi',
    plugins: [...(config.plugins || []), './plugins/withAndroidDevelopmentVariant'],
    android: {
      ...config.android,
      package: isDevelopment ? 'app.lumi.journal.dev' : 'app.lumi.journal',
      permissions: [...new Set(permissions)],
      blockedPermissions: isDevelopment ? [] : releaseBlockedPermissions
    }
  };
};
