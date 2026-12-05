import TinyDebugger from 'tiny-essentials/libs/tools/TinyDebugger';

const buildLogger = new TinyDebugger({ logger: {}, id: '[_main_class_build_reset_]', debugMode: false, useLogColors: true });
export const blogger = buildLogger.toConsole();
buildLogger.debugMode = true;

const appLogger = new TinyDebugger({ logger: {}, id: '[_main_class_app_reset_]', debugMode: false, useLogColors: true });
export const alogger = appLogger.toConsole();
appLogger.debugMode = true;

const modLogger = new TinyDebugger({ logger: {}, id: '[_main_class_mod_reset_]', debugMode: false, useLogColors: true });
export const mlogger = modLogger.toConsole();
modLogger.debugMode = true;
