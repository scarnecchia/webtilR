// pattern: Functional Core
// Omit only optional offline reference material and localization, not computation.
export function omitRuntimeResource(name) {
  return name.startsWith('vfs/') && /\/(doc|help|html|demo)\.(data\.gz|js\.metadata)$|^vfs\/.*\/translations[/.]/.test(name);
}

export function pruneRuntimeDeclarations(source, omitted) {
  for (const name of omitted) {
    const declarations = source.split('\n').filter((line) => /^(loadImage|loadFile)\(/.test(line) && line.includes(`'${name}'`));
    // Image metadata is implicit; data images may supply many declared files.
    if (name.endsWith('.js.metadata') ? declarations.length !== 0 : declarations.length === 0) throw new Error(`unsupported R.js optional resource declaration: ${name}`);
  }
  return source.split('\n').filter((line) => !(/^(loadImage|loadFile)\(/.test(line) && omitted.some((name) => line.includes(`'${name}'`)))).join('\n');
}
