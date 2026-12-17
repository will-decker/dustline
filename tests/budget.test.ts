import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {FrameBudget} from '../src/render/budget'
test('the frame budget ignores isolated spikes and adapts to sustained overload',()=>{
 const budget=new FrameBudget()
 for(let i=0;i<920;i++)assert.ok(!budget.observe(i%8===0?.074:.01667))
 assert.equal(budget.scale,1)
 for(let i=0;i<92;i++)budget.observe(.03333)
 assert.equal(budget.scale,.83)
 for(let i=0;i<320;i++)budget.observe(.047)
 assert.equal(budget.scale,.68)
})
test('a sustained 11 fps on a slow GPU is eligible for a lighter frame',()=>{
 const budget=new FrameBudget()
 for(let i=0;i<92;i++)budget.observe(.091)
 assert.equal(budget.scale,.83)
 for(let i=0;i<920;i++)budget.observe(.6)
 assert.equal(budget.scale,.83)
})
