const { send, requireKey, getStats } = require('../../lib/api');

module.exports = async (req, res) => {
  try {
    if (!(await requireKey(req, res))) return;
    send(res, 200, { ok: true, ...(await getStats()) });
  } catch (e) {
    send(res, 500, { ok: false, error: e.message });
  }
};
