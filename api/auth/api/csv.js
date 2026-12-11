const { send, queryShops, shopsCsv, sendCsv } = require('../../../lib/api');

module.exports = async (req, res) => {
  try {
    const r = await queryShops({ age: 1, sort: 'p', per_page: 1000 }, { perPageDefault: 1000, perPageMax: 1000 });
    sendCsv(res, shopsCsv(r.items), 'radarshops_24h.csv');
  } catch (e) {
    send(res, 500, { error: e.message });
  }
};
