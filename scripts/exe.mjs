// נותן לקובץ ההפעלה של Windows שם ואייקון. רץ בכל מערכת
import * as R from 'resedit';
import { readFileSync, writeFileSync } from 'node:fs';
const [src, ico, out] = process.argv.slice(2),
  exe = R.NtExecutable.from(readFileSync(src), { ignoreCert: true }),
  res = R.NtExecutableResource.from(exe);
const g = R.Resource.IconGroupEntry.fromEntries(res.entries)[0];
R.Resource.IconGroupEntry.replaceIconsForResource(
  res.entries,
  g.id,
  g.lang,
  R.Data.IconFile.from(readFileSync(ico)).icons.map((i) => i.data),
);
const v = R.Resource.VersionInfo.fromEntries(res.entries)[0],
  l = v.getAllLanguagesForStringValues()[0];
v.setStringValues(l, {
  FileDescription: 'Between the Lines',
  ProductName: 'Between the Lines',
  OriginalFilename: 'Between the Lines.exe',
  InternalName: 'Between the Lines',
});
v.setFileVersion(0, 4, 1, 0, l.lang);
v.setProductVersion(0, 4, 1, 0, l.lang);
v.outputToResourceEntries(res.entries);
res.outputResource(exe);
writeFileSync(out, Buffer.from(exe.generate()));
console.log('ok');
