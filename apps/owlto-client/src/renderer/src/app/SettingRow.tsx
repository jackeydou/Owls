import { BetaBadge } from '@renderer/components/ui/badge'
import type { ReactNode } from 'react'

/**
 * A setting's name and explanation on the left, its control on the right. `detail` holds what
 * needs the full width underneath, such as a path. `htmlFor` ties the name to a single control;
 * `labelId` lets a group of controls name itself with it instead. `beta` marks a feature that
 * may still change.
 */
export function SettingRow({
  label,
  description,
  htmlFor,
  labelId,
  detail,
  beta,
  children
}: {
  label: ReactNode
  description?: ReactNode
  htmlFor?: string
  labelId?: string
  detail?: ReactNode
  beta?: boolean
  children?: ReactNode
}) {
  const name = htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <h3 id={labelId}>{label}</h3>
  return (
    <div className="owlto-setting-row">
      <div className="owlto-setting-text">
        {beta ? (
          <div className="owlto-setting-title">
            {name}
            <BetaBadge />
          </div>
        ) : (
          name
        )}
        {description ? <p>{description}</p> : null}
      </div>
      {children}
      {detail ? <div className="owlto-setting-detail">{detail}</div> : null}
    </div>
  )
}
