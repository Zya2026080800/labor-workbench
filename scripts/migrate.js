'use strict';
// 验收整改增量迁移入口：可对既有库反复执行，也可用于冷启动空库。
const db = require('../server/src/db');
const config = require('../server/src/config');

const result = db.migrate();

console.log(`DB=${config.DB_PATH}`);
console.log(`BASE=${result.base}`);
console.log(`ACCEPTANCE=${result.acceptance}`);
console.log(`REASON=${result.reason}`);
for (const line of result.acceptanceLog) console.log(`FIX=${line}`);
console.log(`TABLES=${db.count('table')}`);
console.log(`VIEWS=${db.count('view')}`);
db.close();
process.exit(0);
