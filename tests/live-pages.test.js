const {test}=require('node:test'),assert=require('node:assert/strict');
const {updateLivePages,START,END}=require('../obsidian-plugin/live-pages');
const {LEGACY_PAGES,PAGE_SEEDS}=require('../src/pages');
function fixture(){const files=new Map(Object.entries(LEGACY_PAGES).map(([p,text])=>[p,{path:p,text}]));let writes=0;return {files,get writes(){return writes;},app:{vault:{getAbstractFileByPath:p=>files.get(p),cachedRead:async f=>f.text,process:async(f,fn)=>{f.text=fn(f.text);writes++;}}}};}
test('sustituye solo páginas de ejemplo intactas y muestra materias, notas y tareas reales sin duplicar tareas',async()=>{const f=fixture();const tasks=[{path:'Entrega.md',text:'Resolver integrales',state:'pendiente',due:'2026-10-21',course:'Cálculo 2'}];const docs=[{path:'Materia.md',kind:'course',title:'Cálculo 2',tasks:[]},{path:'Entrega.md',kind:'task',title:'Integral',tasks},{path:'Apunte.md',kind:'note',title:'Sustitución',tasks:[],modified:2}];await updateLivePages(f.app,docs,'2026-10-21');assert.ok(f.files.get('01 - Hoy/Hoy.md').text.includes('Resolver integrales'));assert.ok(!f.files.get('01 - Hoy/Hoy.md').text.includes('Elegir una tarea'));assert.ok(f.files.get('02 - Universidad/Universidad.md').text.includes('Cálculo 2'));const {readDocument}=require('../obsidian-plugin/workbench-model');for(const file of f.files.values())assert.equal(readDocument(file.text,file).tasks.length,0);const n=f.writes;await updateLivePages(f.app,docs,'2026-10-21');assert.equal(f.writes,n);});
test('conserva texto personal, tareas propias y bloques dañados; retira referencias borradas',async()=>{const f=fixture();f.files.get('01 - Hoy/Hoy.md').text='# Hoy\nMi texto\n- [ ] Leer libro\n';f.files.get('04 - Proyectos/Proyectos.md').text='Personal\n'+START;let r=await updateLivePages(f.app,[{path:'X.md',title:'Mi proyecto',kind:'project',tasks:[]}],'2026-10-21');assert.ok(f.files.get('01 - Hoy/Hoy.md').text.includes('Mi texto\n- [ ] Leer libro'));assert.equal(f.files.get('04 - Proyectos/Proyectos.md').text,'Personal\n'+START);assert.ok(r.errors.includes('04 - Proyectos/Proyectos.md'));await updateLivePages(f.app,[],'2026-10-21');assert.ok(!f.files.get('Inicio.md').text.includes('Mi proyecto'));});

test('una tarea de un tablero personalizado se enlaza una vez y se conserva en su origen',async()=>{const f=fixture();f.files.get('04 - Proyectos/Tablero.md').text='# Tablero personal\n- [ ] Trabajo real\n';const {readDocument}=require('../obsidian-plugin/workbench-model');const docs=[readDocument(f.files.get('04 - Proyectos/Tablero.md').text,{path:'04 - Proyectos/Tablero.md',basename:'Tablero'})];await updateLivePages(f.app,docs,'2026-10-21');const text=f.files.get('04 - Proyectos/Tablero.md').text;assert.equal(readDocument(text,{path:'04 - Proyectos/Tablero.md'}).tasks.length,1);assert.ok(text.includes('Trabajo real'));});

test('un tablero Kanban personalizado no recibe listas automáticas que el plugin convertiría en tareas',async()=>{const f=fixture(),p='04 - Proyectos/Tablero.md',text='---\nkanban-plugin: board\n---\n## Mi columna\n- [ ] Mi tarea real\n';f.files.get(p).text=text;const {readDocument}=require('../obsidian-plugin/workbench-model');await updateLivePages(f.app,[readDocument(text,{path:p,basename:'Tablero'})],'2026-10-21');assert.equal(f.files.get(p).text,text);assert.ok(f.files.get('01 - Hoy/Hoy.md').text.includes('Mi tarea real'));});

test('protege Kanban legado basic y un tablero que cambia mientras se actualiza',async()=>{const f=fixture(),p='04 - Proyectos/Tablero.md',text='---\nkanban-plugin: basic\n---\n## Columna\n- [ ] Real\n';f.files.get(p).text=text;await updateLivePages(f.app,[],'2026-10-21');assert.equal(f.files.get(p).text,text);const g=fixture(),process=g.app.vault.process;g.app.vault.process=async(file,fn)=>{if(file.path===p)file.text=text;return process(file,fn);};await updateLivePages(g.app,[],'2026-10-21');assert.equal(g.files.get(p).text,text);});

test('Inicio resume lo último que se hizo, agrupado por día y sin registros, índices ni memoria',async()=>{
  const {summaryOf,recentWork}=require('../obsidian-plugin/live-pages');
  assert.equal(summaryOf('[[Inicio]] · [[Guía]]\nVolver a: [[Guía]]\n\nSe instaló la app en **XAMPP** y quedó en [[Caja Chica|caja]].\n\n## Detalle\nOtra cosa'),'Se instaló la app en XAMPP y quedó en caja.');
  assert.equal(summaryOf('Intro larga\n\n## Resumen\n- Cierre listo\n- Reporte enviado\n\n## Pasos\nNo'),'Cierre listo Reporte enviado');
  assert.equal(summaryOf('```\ncodigo\n```\n<!-- NEURONAS START -->\nbloque\n<!-- NEURONAS END -->\nTexto real'),'Texto real');
  assert.ok(summaryOf('palabra '.repeat(80)).length<=201);
  const at=(d,h)=>new Date(d+'T'+h+':00').getTime();
  const docs=[
    {path:'04 - Proyectos/A.md',title:'A',kind:'note',modified:at('2026-12-08','10:00'),searchText:'Se hizo A.'},
    {path:'04 - Proyectos/B.md',title:'B',kind:'project',modified:at('2026-12-07','09:00'),searchText:'Se hizo B.'},
    {path:'01 - Hoy/Registro IA/2026-12-08.md',title:'Reg',kind:'log',modified:at('2026-12-08','11:00'),searchText:'- **Pedido:** algo'},
    {path:'09 - Memoria IA/Decisiones/X.md',title:'Mem',kind:'note',modified:at('2026-12-08','11:00'),searchText:'memoria'},
    {path:'07 - Recursos/Guía.md',title:'Guía',kind:'note',modified:at('2026-12-08','11:00'),searchText:'- [[a]]\n- [[b]]\n- [[c]]\n- [[d]]\n- [[e]]'},
    {path:'Inicio.md',title:'Inicio',kind:'note',modified:at('2026-12-08','12:00'),searchText:'x'},
    {path:'Viejo.md',title:'Viejo',kind:'note',modified:at('2026-11-01','12:00'),searchText:'viejo'}
  ];
  const out=recentWork('Inicio.md',docs,'2026-12-08',{days:2});
  assert.match(out,/### Hoy\n\n- \*\*\[A\]\(<04%20-%20Proyectos\/A\.md>\)\*\* — Se hizo A\./);
  assert.match(out,/### Ayer\n\n- \*\*\[B\]/);
  for(const hidden of ['Reg','Mem','Guía','Viejo','[Inicio]'])assert.ok(!out.includes(hidden),hidden);
  const f=fixture();await updateLivePages(f.app,docs,'2026-12-08');
  assert.ok(f.files.get('Inicio.md').text.includes('## Lo último que se hizo\n\n### Hoy'));
});
