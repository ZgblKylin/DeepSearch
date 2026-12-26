import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** 每次重新加载模块，使模块级路由 ref 从当前地址栏初始化 */
async function loadRoute() {
  vi.resetModules()
  const module = await import('@/composables/useQueryRoute')
  return module.useQueryRoute()
}

beforeEach(() => {
  window.history.replaceState(null, '', '/')
})

afterEach(() => {
  window.history.replaceState(null, '', '/')
})

describe('图像路由：初始解析', () => {
  it('无 image 参数时保持网页模式', async () => {
    window.history.replaceState(null, '', '/search?q=deepseek')
    const route = await loadRoute()
    expect(route.query.value).toBe('deepseek')
    expect(route.imageQuery.value).toBeNull()
    expect(route.imageUrl.value).toBe('')
    expect(route.isImageMode.value).toBe(false)
  })

  it('?image=<query> 进入图像模式并 trim 查询与图片链接', async () => {
    window.history.replaceState(
      null,
      '',
      '/?image=%20%E6%A9%98%E7%8C%AB%20&imageUrl=%20https%3A%2F%2Fexample.com%2Fa.jpg%20',
    )
    const route = await loadRoute()
    expect(route.imageQuery.value).toBe('橘猫')
    expect(route.imageUrl.value).toBe('https://example.com/a.jpg')
    expect(route.isImageMode.value).toBe(true)
    expect(route.query.value).toBe('')
  })

  it('?image 与 ?image= 都表示图像首页', async () => {
    window.history.replaceState(null, '', '/search?image')
    const bare = await loadRoute()
    expect(bare.imageQuery.value).toBe('')
    expect(bare.imageUrl.value).toBe('')
    expect(bare.isImageMode.value).toBe(true)

    window.history.replaceState(null, '', '/search?image=')
    const explicit = await loadRoute()
    expect(explicit.imageQuery.value).toBe('')
    expect(explicit.isImageMode.value).toBe(true)
  })

  it('q 与 image 同时存在时 isImageMode 为 true，q 仍被读取', async () => {
    window.history.replaceState(
      null,
      '',
      '/?q=deepseek&image=cat&imageUrl=https%3A%2F%2Fexample.com%2Fa.jpg',
    )
    const route = await loadRoute()
    expect(route.isImageMode.value).toBe(true)
    expect(route.imageQuery.value).toBe('cat')
    expect(route.imageUrl.value).toBe('https://example.com/a.jpg')
    expect(route.query.value).toBe('deepseek')
  })
})

describe('图像路由：navigateImage 与 imageHref', () => {
  it('空查询也写 image=，保留 pathname 并清空 q', async () => {
    window.history.replaceState(null, '', '/search?q=old')
    const route = await loadRoute()
    const push = vi.spyOn(window.history, 'pushState')

    route.navigateImage()

    expect(window.location.pathname).toBe('/search')
    expect(window.location.search).toBe('?image=')
    const params = new URLSearchParams(window.location.search)
    expect(params.has('image')).toBe(true)
    expect(params.get('image')).toBe('')
    expect(params.has('q')).toBe(false)
    expect(params.has('imageUrl')).toBe(false)
    expect(route.imageQuery.value).toBe('')
    expect(route.imageUrl.value).toBe('')
    expect(route.isImageMode.value).toBe(true)
    expect(route.query.value).toBe('')
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('写入 trim 后的查询与 imageUrl 并设置路由状态', async () => {
    window.history.replaceState(null, '', '/search?q=old')
    const route = await loadRoute()

    route.navigateImage('  橘猫  ', '  https://example.com/a.jpg  ')

    const params = new URLSearchParams(window.location.search)
    expect(window.location.pathname).toBe('/search')
    expect(params.get('image')).toBe('橘猫')
    expect(params.get('imageUrl')).toBe('https://example.com/a.jpg')
    expect(params.has('q')).toBe(false)
    expect(route.query.value).toBe('')
    expect(route.imageQuery.value).toBe('橘猫')
    expect(route.imageUrl.value).toBe('https://example.com/a.jpg')
    expect(route.isImageMode.value).toBe(true)
  })

  it('imageUrl 为空或纯空白时不追加参数', async () => {
    window.history.replaceState(null, '', '/search')
    const route = await loadRoute()

    route.navigateImage('cat', '   ')

    const params = new URLSearchParams(window.location.search)
    expect(params.get('image')).toBe('cat')
    expect(params.has('imageUrl')).toBe(false)
    expect(route.imageUrl.value).toBe('')
  })

  it('目标地址相同时不重复 pushState', async () => {
    window.history.replaceState(null, '', '/search?image=cat')
    const route = await loadRoute()
    const push = vi.spyOn(window.history, 'pushState')

    route.navigateImage('cat')

    expect(push).not.toHaveBeenCalled()
    expect(route.imageQuery.value).toBe('cat')
  })

  it('imageHref 只构造当前 pathname 下的图像路由，不导航也不改状态', async () => {
    window.history.replaceState(null, '', '/search?q=old')
    const route = await loadRoute()
    const push = vi.spyOn(window.history, 'pushState')
    const before = window.location.href

    const href = route.imageHref('  橘猫  ', '  https://example.com/a.jpg  ')

    expect(href.startsWith('/search?')).toBe(true)
    const params = new URLSearchParams(href.slice(href.indexOf('?') + 1))
    expect(params.get('image')).toBe('橘猫')
    expect(params.get('imageUrl')).toBe('https://example.com/a.jpg')
    expect(params.has('q')).toBe(false)
    expect(route.imageHref('')).toBe('/search?image=')
    expect(route.imageHref('cat', '   ')).not.toContain('imageUrl')
    expect(window.location.href).toBe(before)
    expect(push).not.toHaveBeenCalled()
    expect(route.imageQuery.value).toBeNull()
    expect(route.isImageMode.value).toBe(false)
  })
})

describe('图像路由：navigate / goHome 清空图像状态', () => {
  it('navigate(q) 写 q、清空 image 与 imageUrl，并退出图像模式', async () => {
    window.history.replaceState(
      null,
      '',
      '/search?image=cat&imageUrl=https%3A%2F%2Fexample.com%2Fa.jpg',
    )
    const route = await loadRoute()
    expect(route.isImageMode.value).toBe(true)

    route.navigate('  deepseek  ')

    expect(window.location.pathname).toBe('/search')
    expect(window.location.search).toBe('?q=deepseek')
    expect(route.query.value).toBe('deepseek')
    expect(route.imageQuery.value).toBeNull()
    expect(route.imageUrl.value).toBe('')
    expect(route.isImageMode.value).toBe(false)
  })

  it('goHome 回到无查询串的首页并清空全部状态', async () => {
    window.history.replaceState(
      null,
      '',
      '/search?image=cat&imageUrl=https%3A%2F%2Fexample.com%2Fa.jpg',
    )
    const route = await loadRoute()

    route.goHome()

    expect(window.location.pathname).toBe('/search')
    expect(window.location.search).toBe('')
    expect(route.query.value).toBe('')
    expect(route.imageQuery.value).toBeNull()
    expect(route.imageUrl.value).toBe('')
    expect(route.isImageMode.value).toBe(false)
  })
})

describe('图像路由：syncFromLocation', () => {
  it('popstate 后同时同步 q / image / imageUrl 三个值', async () => {
    const route = await loadRoute()
    window.history.replaceState(
      null,
      '',
      '/search?q=deepseek&image=%20%E7%8B%97%20&imageUrl=%20https%3A%2F%2Fexample.com%2Fdog.jpg%20',
    )

    route.syncFromLocation()

    expect(route.query.value).toBe('deepseek')
    expect(route.imageQuery.value).toBe('狗')
    expect(route.imageUrl.value).toBe('https://example.com/dog.jpg')
    expect(route.isImageMode.value).toBe(true)
  })

  it('无 image 参数时退出图像模式并清空图像状态', async () => {
    window.history.replaceState(
      null,
      '',
      '/?image=cat&imageUrl=https%3A%2F%2Fexample.com%2Fa.jpg',
    )
    const route = await loadRoute()
    expect(route.isImageMode.value).toBe(true)

    window.history.replaceState(null, '', '/search?q=hello')
    route.syncFromLocation()

    expect(route.query.value).toBe('hello')
    expect(route.imageQuery.value).toBeNull()
    expect(route.imageUrl.value).toBe('')
    expect(route.isImageMode.value).toBe(false)
  })

  it('?image 无值是图像首页；仅 imageUrl 不构成图像模式', async () => {
    const route = await loadRoute()

    window.history.replaceState(null, '', '/search?image')
    route.syncFromLocation()
    expect(route.imageQuery.value).toBe('')
    expect(route.imageUrl.value).toBe('')
    expect(route.isImageMode.value).toBe(true)

    window.history.replaceState(
      null,
      '',
      '/search?q=text&imageUrl=https%3A%2F%2Fexample.com%2Fx.jpg',
    )
    route.syncFromLocation()
    expect(route.query.value).toBe('text')
    expect(route.imageQuery.value).toBeNull()
    expect(route.imageUrl.value).toBe('')
    expect(route.isImageMode.value).toBe(false)
  })

  it('空 image= 加 imageUrl 同步为图像首页与图片链接', async () => {
    const route = await loadRoute()
    window.history.replaceState(
      null,
      '',
      '/search?image=&imageUrl=https%3A%2F%2Fexample.com%2Fx.jpg',
    )

    route.syncFromLocation()

    expect(route.imageQuery.value).toBe('')
    expect(route.imageUrl.value).toBe('https://example.com/x.jpg')
    expect(route.isImageMode.value).toBe(true)
  })
})
