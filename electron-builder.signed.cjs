const { build } = require('./package.json');
// The base config ad-hoc signs (identity "-") for the self-updating unsigned build.
const { identity: _adHoc, ...baseMac } = build.mac;

module.exports = {
  ...build,
  publish: [{ provider: 'github', owner: 'vlmbuyd', repo: 'daru', releaseType: 'draft' }],
  forceCodeSigning: true,
  mac: {
    ...baseMac,
    target: [{ target: 'dmg', arch: 'universal' }, { target: 'zip', arch: 'universal' }],
    hardenedRuntime: true,
    notarize: true,
  },
};
