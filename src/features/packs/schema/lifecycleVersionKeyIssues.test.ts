import { describe, expect, it } from 'vitest'
import { type LifecycleTransition, PackManifestSchema } from '@/features/packs/schema'
import {
  XX_MA_RENAMED_RECOMMEND,
  XX_VK_KEY,
  xxVkLifecycle,
  xxVkStep,
} from '@/test/packs/xx/versionKeyLifecycles'
import { lifecycleVersionKeyIssues } from './lifecycleVersionKeyIssues'

const supersedes = (key: string): Partial<LifecycleTransition> => ({
  effects: [{ type: 'supersede', transitions: [key] }],
})
const overrides = (key: string): Partial<LifecycleTransition> => ({
  action: { type: 'body_vote', outcomes: ['grant', 'deny'], overrideAgainst: [key] },
  actors: ['land_board'],
})
const challenged = (key: string): Partial<LifecycleTransition> => ({
  when: {
    fact: 'linked',
    link: 'court_petition',
    quantifier: 'none',
    match: { direction: 'incoming', targetsTransition: [key] },
  },
})

function dropped(key: string, site: string): string {
  return `lifecycle ${XX_VK_KEY}@2: drops transition ${key}, which version 1 names in ${site}`
}

describe('transition keys across lifecycle versions', () => {
  it('refuses a newer version that drops a key an older supersede effect names', () => {
    const v1 = xxVkLifecycle(1, [xxVkStep('grant'), xxVkStep('rescind', supersedes('grant'))])
    const v2 = xxVkLifecycle(2, [xxVkStep('award'), xxVkStep('rescind', supersedes('award'))])
    expect(lifecycleVersionKeyIssues([v1, v2])).toEqual([
      dropped('grant', 'the supersede effect of rescind'),
    ])
  })

  it('refuses a newer version that drops a key an older body vote overrides', () => {
    const v1 = xxVkLifecycle(1, [xxVkStep('recommend'), xxVkStep('vote', overrides('recommend'))])
    const v2 = xxVkLifecycle(2, [xxVkStep('advise'), xxVkStep('vote', overrides('advise'))])
    expect(lifecycleVersionKeyIssues([v1, v2])).toEqual([
      dropped('recommend', 'overrideAgainst of vote'),
    ])
  })

  it('refuses a newer version that drops a key an older link condition targets', () => {
    const v1 = xxVkLifecycle(1, [xxVkStep('grant'), xxVkStep('certify', challenged('grant'))])
    const v2 = xxVkLifecycle(2, [xxVkStep('award'), xxVkStep('certify', challenged('award'))])
    expect(lifecycleVersionKeyIssues([v1, v2])).toEqual([
      dropped('grant', 'a linked condition of certify'),
    ])
  })

  it('checks every older version against every newer one', () => {
    const v1 = xxVkLifecycle(1, [xxVkStep('grant'), xxVkStep('rescind', supersedes('grant'))])
    const v2 = xxVkLifecycle(2, [xxVkStep('grant'), xxVkStep('rescind', supersedes('grant'))])
    const v3 = xxVkLifecycle(3, [xxVkStep('award'), xxVkStep('rescind', supersedes('award'))])
    expect(lifecycleVersionKeyIssues([v3, v1, v2])).toEqual([
      `lifecycle ${XX_VK_KEY}@3: drops transition grant, which version 1 names in the supersede effect of rescind`,
      `lifecycle ${XX_VK_KEY}@3: drops transition grant, which version 2 names in the supersede effect of rescind`,
    ])
  })

  it('accepts a newer version that renames a key nothing names', () => {
    const v1 = xxVkLifecycle(1, [
      xxVkStep('grant'),
      xxVkStep('note'),
      xxVkStep('rescind', supersedes('grant')),
      xxVkStep('certify', challenged('elsewhere')),
    ])
    const v2 = xxVkLifecycle(2, [
      xxVkStep('grant'),
      xxVkStep('memo'),
      xxVkStep('rescind', supersedes('grant')),
      xxVkStep('certify', challenged('elsewhere')),
    ])
    expect(lifecycleVersionKeyIssues([v1, v2])).toEqual([])
  })

  it('refuses the pack through its manifest schema', () => {
    const parsed = PackManifestSchema.safeParse(XX_MA_RENAMED_RECOMMEND.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([
      'lifecycle xx.map_amendment@2: drops transition recommend, which version 1 names in overrideAgainst of final_action',
      'lifecycle xx.map_amendment@2: drops transition recommend, which version 1 names in overrideAgainst of final_action_late',
    ])
  })
})
