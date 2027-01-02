const {execFileSync} = require('node:child_process');
module.exports = function python(args) {
  for (const bin of ['python','python3','py']) {
    try {
      const prefix = bin === 'py' ? ['-3'] : [];
      if (!execFileSync(bin,[...prefix,'--version'],{encoding:'utf8',stdio:'pipe'}).startsWith('Python 3.')) continue;
      return execFileSync(bin,[...prefix,...args],{encoding:'utf8'});
    } catch (error) {
      if (!['ENOENT','EACCES'].includes(error.code) && error.status !== 9009) throw error;
    }
  }
  throw new Error('Install Python 3 to use the optional saved menu fixture.');
};
