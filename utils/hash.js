const crypto = require('crypto');

function hashUrl(url) {
  return crypto.createHash('md5').update(url.trim().toLowerCase()).digest('hex');
}

function hashTitle(title) {
  return crypto.createHash('md5').update(title.trim().toLowerCase()).digest('hex');
}

module.exports = { hashUrl, hashTitle };
