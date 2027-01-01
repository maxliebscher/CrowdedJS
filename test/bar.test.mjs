import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { views } from '../demo/tour.js';

const css=readFileSync(new URL('../demo/style.css',import.meta.url),'utf8');
const rule=selector=>{
  const at=css.indexOf(selector+' {');
  assert.ok(at>=0,selector);
  const body=css.slice(at,css.indexOf('}',at));
  return Object.fromEntries([...body.matchAll(/--([a-z]+): (#[0-9a-f]{6})/g)].map(m=>[m[1],m[2]]));
};
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
const mix=(a,b,share)=>a.map((v,i)=>v*share+b[i]*(1-share));
const light=c=>c.map(v=>v<=.04045 ? v/12.92 : ((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>(Math.max(light(a),light(b))+.05)/(Math.min(light(a),light(b))+.05);

test('every view has a bar tone that keeps text and controls readable',()=>{
  const base=rule(':root');
  for (const {id} of views) {
    const colour={...base,...rule(`:root[data-view=${id}]`)};
    const [bar,ink,muted,accent]=['bar','ink','muted','accent'].map(name=>rgb(colour[name]));
    // Text on the bar, on a hovered button, on the current view and on the accent.
    for (const [what,front,back] of [
      ['title',ink,bar],['quiet text',muted,bar],['accent text',accent,bar],
      ['hovered',ink,mix(ink,bar,.09)],['current view',accent,mix(accent,bar,.11)],['pressed size',bar,accent],
    ]) assert.ok(contrast(front,back)>=4.5,`${id}: ${what} ${contrast(front,back).toFixed(2)}`);
    // Deep tones, no pure white.
    assert.ok(light(bar)<.035,`${id}: bar too light`);
    assert.ok(light(ink)<.85,`${id}: ink too bright`);
  }
});

test('the bar uses no colour outside its custom properties',()=>{
  const bar=css.slice(css.indexOf('footer {'),css.indexOf('/* The capture canvas'));
  assert.ok(!/:[^;{}]*#[0-9a-f]{3,8}\b/i.test(bar),'fixed colour in a bar rule');
});
