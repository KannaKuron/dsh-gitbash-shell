import test from 'node:test'
import assert from 'node:assert/strict'
import { summarizeAgents } from '../src/diagnostics.js'
import { observeToolFace, inlineNeeds } from '../src/inline-tools.js'

test('P2-02 diagnostics count mixed and third-party roots without inferring SDK or duplicate bash', () => {
  for (const legacy of [true, false]) for (const name of ['run_code', 'code_run']) {
    for (const extra of [[], ['structured_output'], ['bash'], ['win_bash'], ['fl_bash']]) {
      const rows = [name, ...extra].map(name => ({ name }))
      const tools = legacy ? { definitions: () => [] } : { getAll: () => rows }
      const agent = { ctx: { get: key => key === 'tools' ? tools : undefined }, session: { requestHeader: () => ({ tools: rows }) } }
      assert.equal(summarizeAgents(new Map([[agent, {}]])).ptc, 1, JSON.stringify(rows))
      let inspections = 0
      const face = observeToolFace({ get: () => ({ inspectCompositions() { inspections++; return [{ modules: [{ moduleName: '@deepseek-ai/dsh-tool-pwsh' }] }] } }) }, { getAll: () => rows }, agent)
      assert.equal(inspections, Number(!extra.some(value => value.endsWith('bash'))))
      assert.equal(inlineNeeds(face).needsBash, inspections === 1)
    }
  }
  for (const [rows, count] of [[undefined, null], [[null], null], [[{ name: 'grep' }], 0]]) {
    const agent = { ctx: { get: () => ({ getAll: () => rows }) } }
    assert.equal(summarizeAgents(new Map([[agent, {}]])).ptc, count)
  }
})
test('alpha1: diagnostics counts only jobs visible to job_list', () => {
  const rows = [
    { id: 'attached-running', owner: 'alpha', status: 'running', attached: true },
    { id: 'attached-done', owner: 'alpha', status: 'completed', attached: true },
    { id: 'detached-running', owner: 'alpha', status: 'running', attached: false },
    { id: 'unowned-finished', status: 'completed' },
    { id: 'other-owner', owner: 'beta', status: 'running' },
  ]
  const jobs = { list: owner => rows.filter(row => row.owner === undefined || row.owner === owner) }
  const agent = { id: 'alpha', ctx: { get: key => key === 'jobs' ? jobs : undefined } }
  assert.deepEqual(summarizeAgents(new Map([[agent, {}]])).jobs, { running: 1, finished: 1 })
})
