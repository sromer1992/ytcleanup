const path = require('node:path');
process.stdout.write(require('./python.cjs')(['-B', path.join(__dirname, 'check_menu.py')]));
