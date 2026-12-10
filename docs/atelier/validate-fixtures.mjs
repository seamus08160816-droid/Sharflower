import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { musicItem } from '../../extension/music-protocol.js';
const fixture=name=>JSON.parse(fs.readFileSync(new URL(`../../tests/fixtures/atelier/${name}.json`,import.meta.url),'utf8'));
const status=fixture('status');assert.equal(status.ok,true);assert.equal(status.data.provider,'atelier');assert.equal(status.data.protocol,1);
assert.match(status.data.session,/^[a-f0-9]{32}$/);
for(const name of ['playing','paused','stopped']){
 const response=fixture(name),data=response.data;
 assert.equal(response.ok,true);assert.equal(data.state,name);assert.equal(data.provider,'atelier');assert.equal(data.protocol,1);
 assert.equal(data.session,status.data.session);assert.ok(data.positionMs>=0&&data.positionMs<=data.durationMs);
 if(name==='stopped'){assert.equal(data.track,null);continue;}
 const track=musicItem(data.track);assert.deepEqual(track,data.track);const bytes=Buffer.from(track.coverUrl.slice(23),'base64');
 assert.equal(createHash('sha256').update(bytes).digest('hex'),track.artworkHash);assert.ok(bytes.length<=65536);
 assert.equal(track.sourceUrl,`atelier://track/${track.id}`);
}
const error=fixture('error');assert.equal(error.ok,false);assert.equal(typeof error.error.code,'string');
console.log('5 actual-WPF fixture envelopes, artwork hashes and dedicated metadata: PASS');
