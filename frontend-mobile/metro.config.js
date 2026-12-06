// Metro config for a standalone Expo app that consumes ../packages/shared.
// frontend-mobile is intentionally NOT an npm workspace (keeps React Native's
// React version independent from the web app), so Metro needs two hints:
//  1. watch the shared package folder (it lives outside this project), and
//  2. resolve the shared package's own dependencies (e.g. zod) from THIS app's
//     node_modules, so the mobile bundle never reaches into the root workspace.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const sharedRoot = path.resolve(projectRoot, '../packages/shared');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [...(config.watchFolders ?? []), sharedRoot];

const upstreamResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = upstreamResolve ?? context.resolveRequest;
  const isBareImport = !moduleName.startsWith('.') && !path.isAbsolute(moduleName);
  if (isBareImport && context.originModulePath.startsWith(sharedRoot)) {
    return resolve(
      { ...context, originModulePath: path.join(projectRoot, 'package.json') },
      moduleName,
      platform,
    );
  }
  return resolve(context, moduleName, platform);
};

module.exports = config;
