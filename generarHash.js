const bcrypt = require('bcryptjs');
bcrypt.hash('nti104', 10).then(h => {
  console.log(h);
  console.log('Largo:', h.length);
});