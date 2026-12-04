const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const API = 'https://naoshang.chen1413.com.cn'
const ROOT = path.resolve(__dirname, '../src')

async function loadMedia(apiBase = API) {
  const context = vm.createContext({ console })
  const cache = new Map()
  function resolveId(file) {
    return String(file || '').replaceAll('\\', '/').replace(/\.js$/, '')
  }
  function get(file) {
    const id = resolveId(file)
    if (cache.has(id)) return cache.get(id)
    let mod
    if (id.endsWith('/config/apiTarget')) {
      mod = new vm.SyntheticModule(['getApiBaseUrl', 'API_TARGET', 'API_HOSTS'], function () {
        this.setExport('getApiBaseUrl', () => apiBase)
        this.setExport('API_TARGET', 'online')
        this.setExport('API_HOSTS', { online: apiBase, local: 'http://localhost:3000' })
      }, { context, identifier: id })
    } else {
      mod = new vm.SourceTextModule(fs.readFileSync(`${id}.js`, 'utf8'), { context, identifier: id })
    }
    cache.set(id, mod)
    return mod
  }
  const mod = get(path.join(ROOT, 'features/commerce/product-media'))
  await mod.link((specifier, parent) => get(path.resolve(path.dirname(parent.identifier), specifier)))
  await mod.evaluate()
  return mod.namespace
}

function pageSource(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8')
}

// Arrays created inside the VM have a different Array prototype than the host.
function host(value) {
  return JSON.parse(JSON.stringify(value))
}

test('productMediaUrl keeps https and prefixes /static and /assets with the API origin', async () => {
  const { productMediaUrl } = await loadMedia()
  assert.equal(productMediaUrl('https://cdn.example.com/col2.png'), 'https://cdn.example.com/col2.png')
  assert.equal(
    productMediaUrl('/static/product/product-cover.jpg'),
    `${API}/static/product/product-cover.jpg`,
  )
  assert.equal(productMediaUrl('/assets/ast_abc123.png/file'), `${API}/assets/ast_abc123.png/file`)
  assert.equal(productMediaUrl('http://evil.example/x.png'), '')
  assert.equal(productMediaUrl('javascript:alert(1)'), '')
  assert.equal(productMediaUrl('/common/icon.png'), '')
  assert.equal(productMediaUrl('product-cover.jpg'), '')
  assert.equal(productMediaUrl(''), '')
  assert.equal(productMediaUrl('/static/product/product-cover.jpg', '/backend-api'), '')
  assert.equal(
    productMediaUrl('/static/a.jpg', 'http://localhost:3000/'),
    'http://localhost:3000/static/a.jpg',
  )
})

test('cover slides prefer carouselUrls, cap at 12, and fall back to coverUrl', async () => {
  const { productCoverSlides, normalizeProductMedia } = await loadMedia()
  assert.deepEqual(host(productCoverSlides({})), [])
  assert.deepEqual(host(productCoverSlides({ coverUrl: '/static/product/product-cover.jpg', carouselUrls: [] })), [
    `${API}/static/product/product-cover.jpg`,
  ])
  assert.deepEqual(host(productCoverSlides({ coverUrl: '/static/product/product-cover.jpg' })), [
    `${API}/static/product/product-cover.jpg`,
  ])

  const many = Array.from({ length: 15 }, (_, i) => `https://cdn.example.com/${i}.png`)
  const slides = productCoverSlides({
    coverUrl: '/static/product/product-cover.jpg',
    carouselUrls: ['/static/one.jpg', 'https://cdn.example.com/two.png', '/static/one.jpg', 'http://bad.example/x.png', ...many],
  })
  assert.equal(slides.length, 12)
  assert.equal(slides[0], `${API}/static/one.jpg`)
  assert.equal(slides[1], 'https://cdn.example.com/two.png')
  assert.equal(slides[2], 'https://cdn.example.com/0.png')
  assert.ok(!slides.includes(`${API}/static/product/product-cover.jpg`))

  const normalized = normalizeProductMedia({
    id: 'col_2',
    title: '记忆大师专栏',
    coverUrl: '/static/product/product-cover.jpg',
    carouselUrls: ['https://cdn.example.com/only.png'],
    skus: [],
  })
  assert.equal(normalized.id, 'col_2')
  assert.equal(normalized.coverUrl, `${API}/static/product/product-cover.jpg`)
  assert.deepEqual(host(normalized.carouselUrls), ['https://cdn.example.com/only.png'])
  assert.deepEqual(host(productCoverSlides(normalized)), ['https://cdn.example.com/only.png'])

  const coverOnly = normalizeProductMedia({ id: 'col_2', coverUrl: '/static/product/product-cover.jpg' })
  assert.deepEqual(host(coverOnly.carouselUrls), [])
  assert.equal(coverOnly.coverUrl, `${API}/static/product/product-cover.jpg`)
  assert.deepEqual(host(productCoverSlides(coverOnly)), [coverOnly.coverUrl])

  const carouselOnly = normalizeProductMedia({
    id: 'x',
    coverUrl: '',
    carouselUrls: ['/static/a.jpg', 'https://cdn.example.com/b.png'],
  })
  assert.equal(carouselOnly.coverUrl, `${API}/static/a.jpg`)
  assert.deepEqual(host(carouselOnly.carouselUrls), [`${API}/static/a.jpg`, 'https://cdn.example.com/b.png'])
  assert.deepEqual(host(productCoverSlides(carouselOnly)), host(carouselOnly.carouselUrls))
})

test('product and column detail pages render a swiper and do not leave 功能开发中 over the hero', () => {
  const column = pageSource('pages/column/detail.vue')
  const product = pageSource('pages/product/detail.vue')
  const commerce = fs.readFileSync(path.join(ROOT, 'services/commerce.js'), 'utf8')
  for (const source of [column, product]) {
    assert.match(source, /productCoverSlides/)
    assert.match(source, /<swiper[\s\S]*coverSlides/)
    assert.doesNotMatch(source, /功能开发中/)
    assert.match(source, /v-if="coverSlides\.length"/)
  }
  assert.match(commerce, /normalizeProductMedia/)
  assert.match(commerce, /getCatalog/)
  assert.match(commerce, /getProduct/)
  assert.match(commerce, /getColumn/)
})
