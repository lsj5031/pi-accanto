import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const INSTALLERS = ['install-pi-accanto.ps1', 'install-pi-accanto.sh'];

export async function prepareRelease({ root = process.cwd(), tag, verify = false } = {}) {
  const json = async file => JSON.parse(await readFile(resolve(root, file), 'utf8'));
  const pkg = await json('package.json'), lock = await json('package-lock.json'), manifest = await json('manifest.json');
  if (!/^v\d+\.\d+\.\d+$/.test(tag || '') || tag !== `v${pkg.version}` || lock.version !== pkg.version || lock.packages[''].version !== pkg.version || manifest.version !== pkg.version) throw new Error('Tag, package, lock and manifest versions must agree.');
  const name = `pi-accanto-${pkg.version}.zip`;
  const archive = resolve(root, 'artifacts', name);
  const expected = structuredClone(manifest);
  delete expected.action.default_popup;
  verifyArchive(archive, expected);

  const firefoxName = `pi-accanto-${pkg.version}-firefox.xpi`;
  const firefoxZip = resolve(root, 'artifacts', firefoxName.replace(/\.xpi$/, '.zip'));
  const firefoxXpi = resolve(root, 'artifacts', firefoxName);
  const firefoxManifest = await json('dist-firefox/manifest.json');
  if (firefoxManifest.version !== pkg.version || !firefoxManifest.browser_specific_settings?.gecko?.id) throw new Error('Invalid Firefox release manifest.');
  verifyArchive(firefoxZip, firefoxManifest);
  const firefoxBytes = await readFile(firefoxZip);
  if (verify && !(await readFile(firefoxXpi)).equals(firefoxBytes)) throw new Error('Firefox XPI differs from the verified ZIP.');
  const hash = createHash('sha256').update(await readFile(archive)).digest('hex');
  const firefoxHash = createHash('sha256').update(firefoxBytes).digest('hex');
  const installerHashes = [];
  for (const installer of INSTALLERS) {
    const data = await readFile(resolve(root, 'scripts', installer));
    installerHashes.push(`${createHash('sha256').update(data).digest('hex')}  ${installer}`);
  }
  const sums = [`${hash}  ${name}`, `${firefoxHash}  ${firefoxName}`, ...installerHashes].join('\n') + '\n';
  const sumPath = resolve(root, 'artifacts/SHA256SUMS');
  const changelog = await readFile(resolve(root, 'CHANGELOG.md'), 'utf8');
  const section = changelog.replaceAll('\r\n', '\n').split(`## ${pkg.version}\n`)[1]?.split('\n## ')[0]?.trim();
  if (!section) throw new Error('Missing maintained release notes.');
  const readme = `https://github.com/lsj5031/pi-accanto/blob/${tag}/README.md`;
  const notes = `${section}

**Chrome.** Use **install-pi-accanto.ps1** on Windows or **install-pi-accanto.sh** on macOS or Linux. The installers download **${name}**, verify its entry in **SHA256SUMS**, and extract it to a permanent folder. [Chrome installation steps](${readme}#chrome)

**Firefox desktop 153+ (experimental).** Download **${firefoxName}** and verify it against **SHA256SUMS**. The unsigned XPI supports persistent installation in Developer Edition or Nightly profiles that allow unsigned add-ons, and temporary installation in regular Firefox. [Firefox installation steps](${readme}#firefox-desktop)
`;
  const notesPath = resolve(root, 'artifacts/RELEASE_NOTES.md');
  if (verify) {
    if (await readFile(sumPath, 'utf8') !== sums) throw new Error('Checksum verification failed.');
    if (await readFile(notesPath, 'utf8') !== notes) throw new Error('Release notes verification failed.');
    for (const installer of INSTALLERS) {
      const source = await readFile(resolve(root, 'scripts', installer));
      const copied = await readFile(resolve(root, 'artifacts', installer));
      if (!source.equals(copied)) throw new Error(`Release installer copy differs: ${installer}`);
    }
  } else {
    await writeFile(firefoxXpi, firefoxBytes);
    await writeFile(sumPath, sums);
    await writeFile(notesPath, notes);
    for (const installer of INSTALLERS) {
      await copyFile(resolve(root, 'scripts', installer), resolve(root, 'artifacts', installer));
    }
  }
  return { name, hash, installers: INSTALLERS };
}

function verifyArchive(archive, expected) {
  // Inspect the actual ZIP, not a staging directory. Reject paths, duplicates,
  // private/config/test files and unexpected top-level content before extraction.
  const names = execFileSync('unzip', ['-Z1', archive], { encoding: 'utf8' }).trim().split(/\r?\n/);
  const privatePath = /(?:^|\/)(?:\.|test(?:s|-results)?(?:\/|\.|-)|credentials(?:\/|\.|-)|secrets?(?:\/|\.|-))|\.(?:pem|key|env|log|zip)$/i;
  if (names.some(n => privatePath.test(n) ||
    n.startsWith('assets/') && !/^assets\/(?:icon-(?:16|32|48|128)\.png|companion\.svg)$/.test(n) ||
    n.startsWith('cmaps/') && !/^cmaps\/(?:[a-zA-Z0-9_.-]+\.bcmap|LICENSE)$/.test(n) ||
    n.startsWith('standard_fonts/') && !/^standard_fonts\/(?:[a-zA-Z0-9_-]+\.(?:ttf|pfb)|LICENSE_[A-Z]+)$/.test(n) ||
    n.startsWith('wasm/') && !/^wasm\/(?:jbig2_nowasm_fallback\.js|openjpeg_nowasm_fallback\.js|LICENSE_(?:JBIG2|OPENJPEG|PDFJS_JBIG2|PDFJS_OPENJPEG))$/.test(n) ||
    n.startsWith('licenses/') && !/^licenses\/[A-Z-]+LICENSE$/.test(n) ||
    n.startsWith('third-party/') && !/^third-party\/(?:index\.json|[@a-zA-Z0-9_-]+\/(?:licen[cs]e|notice|copying)(?:[._-][a-zA-Z0-9_-]+)?)$/i.test(n))) throw new Error('Private or unexpected archive file.');
  if (new Set(names).size !== names.length || names.some(n => n.includes('..') || n.includes('\\') || n.startsWith('/') || !/^(?:assets\/|cmaps\/|standard_fonts\/|wasm\/|licenses\/|third-party\/|(?:manifest\.json|panel\.(?:js|html|css)|companion(?:-bridge|-host)?\.(?:js|html)|background\.js|codemode-worker\.js|page-extract\.js|quickjs\.wasm|basecoat\.css|pdf\.worker\.mjs|bundle-meta\.json|LICENSE|THIRD_PARTY_NOTICES\.md|[A-Z-]+-LICENSE)$)/.test(n))) throw new Error('Unsafe archive structure.');
  for (const n of ['manifest.json', 'panel.js', 'panel.html', 'background.js', 'quickjs.wasm', 'wasm/jbig2_nowasm_fallback.js', 'wasm/openjpeg_nowasm_fallback.js']) if (!names.includes(n)) throw new Error(`Missing archive asset: ${n}`);
  execFileSync('unzip', ['-tq', archive], { stdio: 'pipe' });
  const built = JSON.parse(execFileSync('unzip', ['-p', archive, 'manifest.json'], { encoding: 'utf8' }));
  if (JSON.stringify(built) !== JSON.stringify(expected)) throw new Error('Archive manifest differs from release manifest.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await prepareRelease({ tag: process.argv.find(v => /^v\d/.test(v)) || process.env.GITHUB_REF_NAME, verify: process.argv.includes('--verify') });
  console.log('Release assets verified.');
}
