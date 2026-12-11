module.exports = (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({
    auth: true,
    uid: 852186094,
    name: 'VK User',
    avatar: '',
    email: '',
    plan: 'trial',
    until: Math.floor(Date.now() / 1000) + 3 * 86400,
    autopay: false,
    card: '',
    price: 1990,
    trial_days: 3,
    pay_ready: false,
  }));
};
