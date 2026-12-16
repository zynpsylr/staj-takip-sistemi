import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { api, getToken } from '../api'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export type FormKind = 'ek1' | 'ek1a' | 'ek2'

interface Layout {
  width: number
  height: number
  fields: { key: string; rect: [number, number, number, number] }[]
}

/** Bir kutuya ne konacağını bilen çizici: kutunun boyutu ve ölçek verilir, giriş alanını döndürür. */
export type FieldRenderer = (key: string, size: { w: number; h: number; font: number }) => ReactNode

/**
 * Resmi PDF'i büyük boyutta çizer ve doldurulacak kutuların tam üzerine giriş alanları koyar.
 * Öğrenci formu, kâğıttaki gibi doğrudan PDF'in üzerinde doldurur.
 */
export function PdfFormEditor({ kind, render }: { kind: FormKind; render: FieldRenderer }) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [layout, setLayout] = useState<Layout | null>(null)
  const [doc, setDoc] = useState<pdfjs.PDFDocumentProxy | null>(null)
  const [width, setWidth] = useState(0)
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
    if (!wrap.current) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)))
    ro.observe(wrap.current)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (!doc || !width || !canvas.current) return
    let task: pdfjs.RenderTask | null = null
    doc.getPage(1).then((page) => {
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: width / base.width })
      const ratio = window.devicePixelRatio || 1
      const c = canvas.current!
      c.width = Math.floor(viewport.width * ratio)
      c.height = Math.floor(viewport.height * ratio)
      c.style.height = `${viewport.height}px`
      const ctx = c.getContext('2d')!
      task = page.render({
        canvas: c,
        canvasContext: ctx,
        viewport,
        transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined,
        annotationMode: pdfjs.AnnotationMode.DISABLE,
      })
      task.promise.catch(() => undefined)
    })
    return () => task?.cancel()
  }, [doc, width])

  const s = layout && width ? width / layout.width : 0

  return (
    <div className="pdf-editor" ref={wrap}>
      {err && <p className="error">{err}</p>}
      {!err && !doc && <p className="muted pdf-loading">Resmi form açılıyor…</p>}
      <canvas ref={canvas} className="pdf-canvas" />
      {s > 0 && doc &&
        layout!.fields.map(({ key, rect: [x0, y0, x1, y1] }, i) => {
          const w = (x1 - x0) * s
          const h = (y1 - y0) * s
          const font = Math.max(10, Math.min(9, (y1 - y0) * 0.62) * s)
          return (
            <div key={`${key}-${i}`} className="pdf-field" data-key={key}
              style={{ left: x0 * s, top: (layout!.height - y1) * s, width: w, height: h, fontSize: font }}>
              {render(key, { w, h, font })}
            </div>
          )
        })}
    </div>
  )
}
