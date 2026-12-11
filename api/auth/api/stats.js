const { cors, send, getStats } = require('../../../lib/api');

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  try {
    send(res, 200, await getStats());
  } catch (e) {
    send(res, 500, { error: e.message });
  }
};
