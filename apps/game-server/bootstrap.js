const path = require('path');

// 本地凭据仅在 NODE_ENV 明确为 development/test 时加载，生产环境与未设置情况下都不读取。
// 复用编译后的同一份实现，避免启动脚本与业务代码出现两套规则。
require(path.join(__dirname, 'dist/env/local-env')).loadLocalEnv({
  envFile: path.join(__dirname, '.env.local'),
});

const { Bootstrap } = require('@midwayjs/bootstrap');

// 生产构建后从 dist 加载业务代码；端口与数据库参数全部来自环境变量。
Bootstrap.configure({
  appDir: __dirname,
  baseDir: path.join(__dirname, 'dist'),
}).run();
