module.exports = ({ config }) => {
  // Local `expo run:android` defaults to the installable Dev variant. EAS
  // profiles set APP_VARIANT explicitly; production builds also run with
  // EAS_BUILD=true, so they retain the production config.
  const isEasBuild = process.env.EAS_BUILD || process.env.EAS_BUILD_PROFILE;
  const variant = process.env.APP_VARIANT || (isEasBuild ? 'production' : 'development');
  const isDevelopment = variant === 'development';
  return {
    ...config,
    scheme: isDevelopment ? 'lumi-dev' : 'lumi',
    plugins: [...(config.plugins || []), './plugins/withAndroidDevelopmentVariant'],
    android: {
      ...config.android,
      package: isDevelopment ? 'app.lumi.journal.dev' : 'app.lumi.journal',
      permissions: isDevelopment
        ? ['android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE']
        : config.android?.permissions,
      blockedPermissions: isDevelopment ? [] : [
        'android.permission.INTERNET',
        'android.permission.ACCESS_NETWORK_STATE',
        'android.permission.RECORD_AUDIO',
        'android.permission.CAMERA',
        'android.permission.SYSTEM_ALERT_WINDOW',
        'com.google.android.c2dm.permission.RECEIVE'
      ]
    }
  };
};
