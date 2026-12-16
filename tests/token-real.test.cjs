// Run after npm install. Exercises the installed OpenAI tokenizers, not mocks.
const assert=require('node:assert/strict');
(async()=>{for(const encoding of ['o200k_base','cl100k_base']){const {countTokens}=await import('gpt-tokenizer/encoding/'+encoding);assert.equal(countTokens(''),0);assert.equal(countTokens('Hello world'),2);assert.equal(countTokens('antidisestablishmentarianism'),6);assert.ok(countTokens('日本語😀')>0);assert.ok(countTokens('<|endoftext|>',{disallowedSpecial:new Set()})>0);console.log('PASS actual tokenizer',encoding);}})().catch(e=>{console.error(e);process.exitCode=1;});
