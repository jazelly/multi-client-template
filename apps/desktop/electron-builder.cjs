const { WEB_ORIGIN, DESKTOP_UPDATE_URL, GITHUB_REPOSITORY } = process.env;
if (!WEB_ORIGIN?.startsWith('https://') || new URL(WEB_ORIGIN).origin !== WEB_ORIGIN) {
  throw new Error('Set WEB_ORIGIN to the public web origin.');
}
const feed = DESKTOP_UPDATE_URL || 'https://github.com/' + GITHUB_REPOSITORY + '/releases/latest/download';
const url = new URL(feed);
if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
  throw new Error('Set a public HTTPS update URL without credentials.');
}
module.exports = {
  appId: 'com.example.multiclient',
  productName: 'Fieldnotes',
  files: ['main.cjs', 'preload.cjs'],
  directories: { output: 'release' },
  extraMetadata: { webOrigin: WEB_ORIGIN },
  npmRebuild: false, // Pure JS dependencies are already installed from the workspace lockfile.
  forceCodeSigning: true,
  mac: { target: ['zip', 'dmg'], notarize: true },
  win: { target: 'nsis' },
  publish: { provider: 'generic', url: feed },
};
