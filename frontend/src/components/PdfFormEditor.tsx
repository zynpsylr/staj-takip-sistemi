import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { api, getToken } from '../api'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

/** Tarayıcı PDF görüntüleyicisinde %100: 1 pt = 96/72 px. */
const PX = 96 / 72

export type FormKind = 'ek1' | 'ek1a' | 'ek2'

interface Layout {
  width: number
  height: number
  fields: { key: string; rect: [number, number, number, number] }[]
}

/** Bir kutuya ne konacağını bilen çizici: kutunun boyutu verilir, giriş alanını döndürür. */
export type FieldRenderer = (key: string, size: { w: number; h: number; font: number }) => ReactNode

/**
 * Sitenin kendi PDF görüntüleyicisi: tarayıcınınkine benzer araç çubuğu (yakınlaştır, indir, yazdır)
 * ve resmî formun kutularına yazılabilen alanlar. Yazılanlar başvuruya kaydedilir.
 */
export function PdfFormViewer({ kind, render, title, onDownload }: {
  kind: FormKind; render: FieldRenderer; title: string; onDownload: () => void
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [layout, setLayout] = useState<Layout | null>(null)
  const [doc, setDoc] = useState<pdfjs.PDFDocumentProxy | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [avail, setAvail] = useState({ w: 0, h: 0 })
  const [zoom, setZoom] = useState<number | 'fit'>('fit')
  const [err, setErr] = useState('')

  useEffect(() => {
    let cancelled = false
    setDoc(null)
    setLayout(null)
    setErr('')
    api<Layout>(`/api/forms/layout/${kind}`).then((l) => !cancelled && setLayout(l)).catch(() => setErr('Form yüklenemedi'))
    fetch(`/api/forms/blank/${kind}`, { headers: { Authorization: `Bearer ${getToken()}` } })
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
      .then((buf) => pdfjs.getDocument({ data: buf }).promise)
      .then((d) => !cancelled && setDoc(d))
      .catch(() => !cancelled && setErr('Form yüklenemedi'))
    return () => {
      cancelled = true
    }
  }, [kind])

  useEffect(() => {
    if (!stage.current) return
    const ro = new ResizeObserver(([e]) => setAvail({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }))
    ro.observe(stage.current)
    return () => ro.disconnect()
  }, [])

  const pageW = layout?.width ?? 595.3
  const pageH = layout?.height ?? 841.89
  // Tarayıcının görüntüleyicisindeki gibi: varsayılan olarak sayfa genişliğe sığar, aşağı kaydırılır
  // Hocanın Belgeler sayfasındaki tarayıcı görüntüleyicisiyle aynı boyut: %80 (1 pt = 4/3 px, %100 = gerçek boyut)
  const fitScale = avail.w ? Math.min((avail.w - 28) / pageW, PX * 0.8) : 0
  void pageH
  const scale = zoom === 'fit' ? fitScale : zoom
  const width = Math.floor(pageW * scale)

  useEffect(() => {
    if (!doc || !width || !canvas.current) return
    let task: pdfjs.RenderTask | null = null
    void doc.getPage(1).then((page) => {
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: width / base.width })
      const ratio = Math.max(2, window.devicePixelRatio || 1)
      const c = canvas.current!
      c.width = Math.floor(viewport.width * ratio)
      c.height = Math.floor(viewport.height * ratio)
      c.style.width = `${viewport.width}px`
      c.style.height = `${viewport.height}px`
      task = page.render({
        canvas: c,
        canvasContext: c.getContext('2d')!,
        viewport,
        transform: [ratio, 0, 0, ratio, 0, 0],
        annotationMode: pdfjs.AnnotationMode.DISABLE,
      })
      task.promise.catch(() => undefined)
    })
    return () => task?.cancel()
  }, [doc, width])

  const s = layout && width ? width / layout.width : 0
  const step = (d: number) => setZoom(PX * Math.min(3, Math.max(0.3, Math.round(((scale || PX) / PX + d) * 10) / 10)))

  return (
    <div className="doc-frame"><div className="pdfv" ref={wrap}>
      <div className="pdfv-bar">
        <span className="pdfv-title" title={title}>{title}</span>
        <div className="pdfv-center">
          <span className="pdfv-page">1</span><span className="pdfv-of">/ 1</span>
          <span className="pdfv-sep" />
          <button type="button" aria-label="Uzaklaştır" title="Uzaklaştır" onClick={() => step(-0.1)}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 12h14" stroke="currentColor" strokeWidth="2" /></svg>
          </button>
          <span className="pdfv-zoom">{Math.round((scale / PX) * 100)}%</span>
          <button type="button" aria-label="Yakınlaştır" title="Yakınlaştır" onClick={() => step(0.1)}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 12h14M12 5v14" stroke="currentColor" strokeWidth="2" /></svg>
          </button>
          <span className="pdfv-sep" />
          <button type="button" className={zoom === 'fit' ? 'on' : ''} title="Genişliğe sığdır" aria-label="Genişliğe sığdır" onClick={() => setZoom('fit')}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="6" y="3" width="12" height="18" rx="1.5" /><path d="M12 8v8M9.5 10.5 12 8l2.5 2.5M9.5 13.5 12 16l2.5-2.5" /></svg>
          </button>
        </div>
        <div className="pdfv-right">
          <button type="button" title="İndir" aria-label="İndir" onClick={onDownload}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14" /></svg>
          </button>
        </div>
      </div>
      <div className="pdfv-stage" ref={stage}>
        {err && <p className="error">{err}</p>}
        {!err && !doc && <p className="pdfv-loading">Resmî form açılıyor…</p>}
        <div className="pdfv-page-box" style={{ width: width || undefined }}>
          <canvas ref={canvas} className="pdf-canvas" />
          {s > 0 && doc &&
            layout!.fields.map(({ key, rect: [x0, y0, x1, y1] }, i) => {
              const w = (x1 - x0) * s
              const h = (y1 - y0) * s
              const font = Math.min(9, (y1 - y0) * 0.62) * s
              return (
                <div key={`${key}-${i}`} className="pdf-field" data-key={key}
                  style={{ left: x0 * s, top: (layout!.height - y1) * s, width: w, height: h, fontSize: font }}>
                  {render(key, { w, h, font })}
                </div>
              )
            })}
        </div>
      </div>
    </div></div>
  )
}
