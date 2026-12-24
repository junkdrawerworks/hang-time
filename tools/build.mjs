// The whole game as one HTML file, for places that take a single page:  node tools/build.mjs  →  dist/hang-time.html
// dist/artifact.html is the same with a description for the place it's published. The site itself doesn't need this.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const read = (f, how = 'utf8') => readFileSync(new URL('../' + f, import.meta.url), how);
const done = new Map(), order = []; // done: module → the names it exports
function add(name) { // each module becomes a function that returns what it exported
  if (done.has(name)) return;
  let src = read('js/' + name + '.js');
  const names = [];
  done.set(name, names);
  src = src.replace(/^import \* as (\w+) from '\.\/([\w-]+)\.js';$/gm, (_, as, from) => { add(from); return `const ${as} = M[${JSON.stringify(from)}];`; })
    .replace(/^import (\{[^}]+\}) from '\.\/([\w-]+)\.js';$/gm, (_, what, from) => { add(from); for (const n of what.match(/\w+/g)) if (!done.get(from).includes(n)) throw new Error(`${name} asks for ${n}, and no export of that name was found in ${from}`); return `const ${what} = M[${JSON.stringify(from)}];`; })
    .replace(/^export (const|function|class|async function) (\w+)/gm, (_, kind, n) => { names.push(n); return `${kind} ${n}`; })
    // `export const A = 1, B = 2;` on one line
    .replace(/^(const \w+ = [^,;(){}]+, )(\w+)( = [^,;(){}]+;)/gm, (all, a, n, z) => { names.push(n); return all; });
  if (/^(import|export) /m.test(src)) throw new Error('missed an import or export in ' + name + ': ' + src.match(/^(import|export) .*/m)[0]);
  order.push(`M[${JSON.stringify(name)}] = (() => {\n${src}\nreturn { ${[...new Set(names)].join(', ')} };\n})();`);
}
add('app');
const js = `const M = {};\n${order.join('\n')}`.replace(/<\/script/g, '<\\/script');
const css = read('css/app.css').replace(/url\(\.\.\/(fonts\/[\w-]+\.woff2)\)/g, (_, f) => `url(data:font/woff2;base64,${read(f, 'base64')})`);
const html = read('index.html');
const body = html.match(/<body>([\s\S]*)<\/body>/)[1].replace(/ *<script type="module" src="js\/app\.js"><\/script>\n/, '');
const inside = `<style>\n${css}\n</style>\n${body}<script type="module">\n${js}\n</script>\n`;
mkdirSync(new URL('../dist', import.meta.url), { recursive: true });
writeFileSync(new URL('../dist/artifact.html', import.meta.url), `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<title>Hang Time</title>\n<meta name="claude:search" content="Hang Time is a physics puzzle game played on a painted garage peg board. You hang tools (a wrench, a handsaw, a funnel, a pipe elbow, a tape measure, a magnet, a heat gun, a hammer) to steer a falling ball bearing into a coffee can. It has eighty boards, a daily board and a free mode with tuned wrenches that play music. A marble run, in the spirit of The Incredible Machine. Red tool chest, teal board, pine frame.">\n</head>\n<body>\n${inside}</body>\n</html>\n`);
writeFileSync(new URL('../dist/hang-time.html', import.meta.url), `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<title>Hang Time</title>\n</head>\n<body>\n${inside}</body>\n</html>\n`);
console.log('built', Math.round(inside.length / 1024), 'KB');
