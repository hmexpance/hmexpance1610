const { adapt } = require('./_adapter');
const notify = require('../../api/notify');
exports.handler = async () => adapt(notify)({
  httpMethod: 'GET', body: '', queryStringParameters: { slot: 'afternoon' },
  headers: { authorization: 'Bearer ' + process.env.CRON_SECRET },
});
exports.config = { schedule: '30 8 * * *' };
