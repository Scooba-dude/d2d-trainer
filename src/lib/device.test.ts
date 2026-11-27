import { describe, expect, it } from 'vitest'
import { iosVersion } from './device'

describe('iosVersion', () => {
  it('uses the Safari version once the iOS part is frozen (iOS 26+)', () => {
    const ua =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1'
    expect(iosVersion(ua)).toBe('27.2')
  })

  it('uses the iOS part on older phones', () => {
    const ua =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1'
    expect(iosVersion(ua)).toBe('18.4.1')
  })

  it('uses the iOS part when there is no Safari version (Home Screen app on some versions)', () => {
    const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
    expect(iosVersion(ua)).toBe('17.5')
  })
})
