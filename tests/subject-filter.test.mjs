import test from 'node:test';
import assert from 'node:assert/strict';
import {prepare, filterLibrary, countSubjects} from '../extension/library.js';
import {detectSubjects} from '../extension/subjects.js';
import {loadPreferences, updatePreferences, changeSubjects, changeMarks, withoutVideos, keyFor} from '../extension/preferences.js';

const rows = [
  {id:'video000001', title:'My travel photography setup', channel:'Studio', progress:100},
  {id:'video000002', title:'Visiting Tokyo', channel:'Studio', progress:40},
  {id:'video000003', title:'My camera setup', channel:'Cameras', progress:100},
  {id:'video000004', title:'A quiet day', channel:'Studio'},
];
const owner = '/@studio';
const travel = 'Travel';
const photo = 'Photography & Videography';
const names = list => list.map(item=>item.id);

function localDB() {
  const store = new Map();
  return {
    getItem:key=>store.get(key),
    setItem:(key,value)=>store.set(key,value),
    removeItem:key=>store.delete(key),
  };
}

test('disabled subjects leave rows unlabelled even with saved manual corrections', () => {
  const prefs = changeSubjects({}, rows[0].id, ['Manual']);
  assert.ok(prepare(rows,prefs).every(item => !('subjects' in item)));
  let calls = 0;
  const enabled = prepare(rows,prefs,new Map(),()=>{ calls++; return ['Test']; });
  assert.equal(calls,3);
  assert.deepEqual(enabled[0].subjects,['Manual']);
});

test('subjects combine by union, intersect other filters and count a video only once', () => {
  const dates = new Map([[rows[0].id,'2026-05-21'],[rows[1].id,'2026-05-22']]);
  const items = prepare(rows,{dates},new Map(),detectSubjects);
  assert.deepEqual([...countSubjects(items)].sort(),[[photo,2],[travel,2],['Uncategorised',1]].sort());
  const options={subjects:new Set([travel,photo])};
  const filter = (query='',status='all') => filterLibrary(items,query,status,'original',options);
  assert.deepEqual(names(filter().shown),names(rows.slice(0,3)));
  assert.equal(filter().counts.watched,2);
  options.channels = new Set(['name:Studio']);
  assert.deepEqual(names(filter('','watched').shown),[rows[0].id]);
  assert.deepEqual(names(filter('Tokyo').shown),[rows[1].id]);
  options.date={preset:'custom',from:'2026-05-22',to:'2026-05-22'};
  assert.deepEqual(names(filter().shown),[rows[1].id]);
  assert.equal(filter().counts.watched,0);
});

test('only manual corrections persist, scoped by owner and removed with the confirmed ID', () => {
  const storage=localDB();
  const id=rows[0].id;
  const edit=change=>updatePreferences(owner,change,storage);
  edit(p=>changeSubjects(p,id,['Custom',photo]));
  edit(p=>changeSubjects(p,rows[1].id,['Uncategorised']));
  edit(p=>changeMarks(p,[rows[1].id],false));
  const saved=loadPreferences(owner,storage);
  assert.equal(loadPreferences('/@other',storage).subjects,undefined);
  assert.ok(!storage.getItem(keyFor(owner)).includes(rows[0].title));
  assert.deepEqual(prepare(rows,saved,new Map(),detectSubjects)[0].subjects,['Custom',photo]);
  edit(p=>withoutVideos(p,new Set([id])));
  const updated=loadPreferences(owner,storage);
  assert.deepEqual([...updated.subjects],[[rows[1].id,['Uncategorised']]]);
  assert.ok(updated.marked.has(rows[1].id));
  edit(p=>changeSubjects(p,rows[1].id,null));
  assert.equal(loadPreferences(owner,storage).subjects,undefined);
  assert.ok(loadPreferences(owner,storage).marked.has(rows[1].id));
});

test('invalid subject edits cannot overwrite saved marks or labels', () => {
  const storage=localDB();
  const id=rows[0].id;
  const set=names=>updatePreferences(owner,p=>changeSubjects(p,id,names),storage);
  set(['One']);
  for (const labels of [[],[''],['   '],['A','A'],['One','Uncategorised'],['x'.repeat(49)],[42]]) {
    assert.throws(()=>set(labels));
  }
  assert.deepEqual(loadPreferences(owner,storage).subjects.get(id),['One']);
  const damaged=JSON.stringify({marked:[id],dates:[],subjects:[[id,{}]]});
  storage.setItem(keyFor(owner),damaged);
  assert.throws(()=>set(['Two']));
  assert.equal(storage.getItem(keyFor(owner)),damaged);
});
