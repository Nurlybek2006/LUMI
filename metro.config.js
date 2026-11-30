const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// Local Android builds keep Gradle and CMake caches beside the source tree.
config.resolver.blockList.push(/(?:^|[\\/])(?:\.gradle-home|\.cxx-short)(?:[\\/]|$)/);
module.exports = config;
