'use client'

import ProductImage from '@/components/ui/ProductImage'
import { C } from '@/constants/theme'
import type { Product } from '@/types'

import PAOSymbol from './PAOSymbol'

interface ProductCertification {
  label: string
  url: string
  org: string
  status: string
}

interface ProductMediaProps {
  product: Product
  paoMonths: number
  certifications: ProductCertification[]
}

export default function ProductMedia({ product, paoMonths, certifications }: ProductMediaProps) {
  return (
    // Plain div on purpose: an entrance fade here server-rendered the LCP photo
    // at opacity:0, so it stayed invisible until hydration.
    <div className="pdp-media">
      <div className="pdp-photo">
        {/* LCP element on every PDP: must not be lazy-loaded. */}
        <ProductImage
          product={product}
          priority
          sizes="(max-width: 1024px) 90vw, 560px"
          fit="cover"
        />
      </div>

      {paoMonths && (
        <div
          style={{
            marginTop: 16,
            padding: '12px 16px',
            background: C.goldPale,
            borderRadius: 12,
            border: `1px solid ${C.border}`,
          }}
        >
          <PAOSymbol months={paoMonths} />
          <p style={{ fontSize: 12, color: C.muted, marginTop: 8, lineHeight: 1.5 }}>
            Store in a cool, dry place away from direct sunlight. Best before date printed on
            packaging.
          </p>
        </div>
      )}

      <ul className="pdp-evidence" aria-label="Claim evidence status">
        {certifications.map((cert) => (
          <li key={cert.label}>
            {cert.url ? (
              <a href={cert.url} title={`${cert.label}: ${cert.org}`}>
                {cert.label}
              </a>
            ) : (
              <span>{cert.label}</span>
            )}
            <span className="pdp-evidence__status">{cert.status}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
