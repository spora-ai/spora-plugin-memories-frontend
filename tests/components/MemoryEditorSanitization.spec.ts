// @vitest-environment jsdom
/**
 * MemoryEditor — markdown sanitization at the preview boundary.
 *
 * Runs in jsdom rather than the default happy-dom because DOMPurify
 * delegates parsing to the host environment's `<script>` handling (the
 * raw-text content model). happy-dom's parser does not honour that
 * model, so a `<script>` inside an allowed block element survives
 * sanitization under happy-dom even though a real browser strips it.
 * jsdom's HTML parser matches browser behaviour closely enough for the
 * assertions below to reflect what an operator's browser would render.
 *
 * `MemoryEditor.spec.ts` covers the same wiring under happy-dom; it can
 * only assert that the editor does not pass md-editor-v3's identity
 * mapping, because under happy-dom DOMPurify does not remove anything.
 */
import { mount } from '@vue/test-utils'
import { describe, it, expect, vi } from 'vitest'
import MemoryEditor from '../../src/components/MemoryEditor.vue'
import type { PluginHostContext } from '../../src/shims'

const SAMPLE_UUID_A = '11111111-1111-7111-b012-111111111111'

const createMemory = (overrides = {}) => ({
    id: SAMPLE_UUID_A,
    principal_id: 1,
    agent_id: 3,
    scope: 'agent' as const,
    type: 'context' as const,
    name: 'Test Memory',
    summary: 'A test summary',
    content: 'Test content',
    order: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
})

function makeHostContext(): PluginHostContext {
    return {
        api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
        pinia: null,
        theme: 'light',
        locale: 'en',
        route: null,
        router: null,
    }
}

/**
 * The preview's sanitized HTML, as the editor stub exposes it.
 *
 * The stub calls the `:sanitize` prop with the body wrapped in `<p>` and
 * publishes the result as `data-md-sanitized` — the same string md-editor-v3
 * would hand to the preview DOM.
 */
async function previewHtml(content: string): Promise<string> {
    const wrapper = mount(MemoryEditor, {
        props: { memory: createMemory({ content }), hostContext: makeHostContext() },
    })
    await wrapper.setProps({ memory: createMemory({ content }) })
    const editor = wrapper.find('[data-testid="md-editor-stub"]')
    return editor.attributes('data-md-sanitized') ?? ''
}

describe('MemoryEditor — markdown sanitization', () => {
    // A memory body is user-controlled markdown stored on the backend. The
    // preview renders it as HTML, so anything executable in the body would
    // run in the operator's session — with the plugin's own origin. The
    // editor passes `DOMPurify.sanitize` to md-editor-v3 for exactly this
    // reason, and these assertions are what proves it still holds.
    it('removes a script element from the body', async () => {
        const html = await previewHtml('before <script>alert(1)</script> after')
        expect(html).not.toContain('script')
        expect(html).not.toContain('alert(1)')
    })

    it('removes an inline event handler', async () => {
        const html = await previewHtml('<img src="x" onerror="alert(1)">')
        expect(html).not.toContain('onerror')
    })

    it('removes a javascript: URL', async () => {
        const html = await previewHtml('<a href="javascript:alert(1)">click</a>')
        expect(html).not.toContain('javascript:')
    })

    it('removes a script element inside an SVG', async () => {
        const html = await previewHtml('<svg><script>alert(1)</script></svg>')
        expect(html).not.toContain('alert(1)')
    })

    // The sanitiser must not become so aggressive that ordinary content
    // stops rendering — a preview that shows nothing is not a fix.
    //
    // This asserts the sanitising step, not the markdown rendering: the
    // `md-editor-v3` stub replaces the renderer, so what reaches
    // `:sanitize` is the body as written. In production the renderer turns
    // that into HTML first and the sanitiser sees the result — so the
    // markup below stands in for what the renderer would have produced.
    it('keeps safe content intact', async () => {
        const html = await previewHtml('<strong>bold</strong> and <a href="https://example.com">a link</a>')
        expect(html).toContain('<strong>bold</strong>')
        expect(html).toContain('href="https://example.com"')
    })
})
