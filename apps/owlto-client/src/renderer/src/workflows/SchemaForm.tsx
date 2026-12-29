import type { WorkflowJsonSchema } from '@owlto/sdk/shared/workflows'
import { Button } from '@renderer/components/ui/button'
import { IconButton } from '@renderer/components/ui/icon-button'
import { PlusIcon, TrashIcon } from '@renderer/components/ui/icons'
import { Select } from '@renderer/components/ui/select'
import { Switch } from '@renderer/components/ui/switch'
import { type ReactNode, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'

/**
 * A form built from a JSON Schema that a workflow script wrote with zod (`static params`, or
 * a `waitForEvent` schema). It covers what zod's JSON Schema output holds for JSON values:
 * objects, strings (with enums and common formats), numbers, booleans, arrays and nullable
 * fields; anything else is edited as JSON text in its own field.
 */

type Schema = WorkflowJsonSchema
type Kind = 'object' | 'string' | 'number' | 'integer' | 'boolean' | 'enum' | 'array' | 'json'
type Errors = Record<string, string>

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Strips a `null` branch, so a nullable field is edited as its other type. */
function unwrap(schema: Schema): Schema {
  const anyOf = schema.anyOf
  if (Array.isArray(anyOf)) {
    const rest = anyOf.filter((s) => !(isObject(s) && s.type === 'null'))
    if (rest.length === 1 && isObject(rest[0]))
      return { ...rest[0], ...pick(schema, ['default', 'description', 'title']) }
    if (rest.length && rest.every((s) => isObject(s) && 'const' in s))
      return {
        ...pick(schema, ['default', 'description', 'title']),
        enum: rest.map((s) => (s as Schema).const)
      }
  }
  if ('const' in schema) return { ...schema, enum: [schema.const] }
  return schema
}

function pick(schema: Schema, keys: string[]): Schema {
  return Object.fromEntries(keys.filter((key) => key in schema).map((key) => [key, schema[key]]))
}

function kindOf(schema: Schema): Kind {
  if (Array.isArray(schema.enum) && schema.enum.length) return 'enum'
  switch (schema.type) {
    case 'object':
      return isObject(schema.properties) ? 'object' : 'json'
    case 'array':
      return isObject(schema.items) ? 'array' : 'json'
    case 'string':
    case 'number':
    case 'integer':
    case 'boolean':
      return schema.type
    default:
      return 'json'
  }
}

/** The value a form starts with: defaults, `false` for switches, and nested objects. */
export function initialValue(schema: Schema): unknown {
  const s = unwrap(schema)
  if ('default' in s) return s.default
  const kind = kindOf(s)
  if (kind === 'boolean') return false
  if (kind === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(s.properties as Record<string, Schema>)) {
      const value = initialValue(child)
      if (value !== undefined) out[key] = value
    }
    return out
  }
  return undefined
}

/**
 * Checks the value against the schema with zod and returns messages by field path ('' for
 * the whole value). Empty when it matches, or when zod cannot read the schema: the engine
 * still checks it.
 */
export function checkValue(
  schema: Schema,
  value: unknown,
  t: (key: string, options?: Record<string, unknown>) => string
): Errors {
  let validator: z.ZodType
  try {
    validator = z.fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0])
  } catch {
    return {}
  }
  const parsed = validator.safeParse(value)
  if (parsed.success) return {}
  const errors: Errors = {}
  for (const issue of parsed.error.issues) {
    const path = issue.path.join('.')
    if (errors[path]) continue
    errors[path] = issueText(issue, t)
  }
  return errors
}

function issueText(
  issue: z.core.$ZodIssue,
  t: (key: string, options?: Record<string, unknown>) => string
): string {
  if (issue.code === 'invalid_type' && issue.input === undefined)
    return t('workflows.form.required')
  if (issue.code === 'too_small') {
    const count = Number(issue.minimum)
    if (issue.origin === 'string') return t('workflows.form.tooShort', { count })
    if (issue.origin === 'array') return t('workflows.form.tooFew', { count })
    return t('workflows.form.min', { value: String(issue.minimum) })
  }
  if (issue.code === 'too_big') {
    const count = Number(issue.maximum)
    if (issue.origin === 'string') return t('workflows.form.tooLong', { count })
    if (issue.origin === 'array') return t('workflows.form.tooMany', { count })
    return t('workflows.form.max', { value: String(issue.maximum) })
  }
  if (issue.code === 'invalid_format') return t('workflows.form.format')
  return t('workflows.form.invalid')
}

/** A field's label: the script's `.describe()` text, else its key. */
const labelOf = (schema: Schema, key: string) =>
  typeof schema.description === 'string' && schema.description
    ? schema.description
    : typeof schema.title === 'string' && schema.title
      ? schema.title
      : key

export function SchemaForm({
  schema,
  value,
  errors,
  onChange
}: {
  schema: Schema
  value: unknown
  errors: Errors
  onChange: (value: unknown) => void
}) {
  const s = unwrap(schema)
  // The usual shape: an object whose fields are the form. Anything else is one field.
  if (kindOf(s) === 'object')
    return (
      <div className="workflow-form">
        <ObjectFields schema={s} value={value} path="" errors={errors} onChange={onChange} />
        {errors[''] ? <FieldError text={errors['']} /> : null}
      </div>
    )
  return (
    <div className="workflow-form">
      <Field
        schema={s}
        label={labelOf(s, '')}
        value={value}
        path=""
        errors={errors}
        onChange={onChange}
      />
    </div>
  )
}

function ObjectFields({
  schema,
  value,
  path,
  errors,
  onChange
}: {
  schema: Schema
  value: unknown
  path: string
  errors: Errors
  onChange: (value: unknown) => void
}) {
  const current = isObject(value) ? value : {}
  const properties = schema.properties as Record<string, Schema>
  return (
    <>
      {Object.entries(properties).map(([key, child]) => {
        const childPath = path ? `${path}.${key}` : key
        return (
          <Field
            key={key}
            schema={unwrap(child)}
            label={labelOf(child, key)}
            value={current[key]}
            path={childPath}
            errors={errors}
            onChange={(next) => {
              const copy = { ...current }
              if (next === undefined) delete copy[key]
              else copy[key] = next
              onChange(copy)
            }}
          />
        )
      })}
    </>
  )
}

function Field({
  schema,
  label,
  hideLabel = false,
  value,
  path,
  errors,
  onChange
}: {
  schema: Schema
  label: string
  /** Kept for screen readers only, as for the rows of a list. */
  hideLabel?: boolean
  value: unknown
  path: string
  errors: Errors
  onChange: (value: unknown) => void
}) {
  const id = useId()
  const kind = kindOf(schema)
  const error = errors[path]
  if (kind === 'object')
    return (
      <fieldset className="workflow-form-group">
        <legend>{label}</legend>
        <ObjectFields
          schema={schema}
          value={value}
          path={path}
          errors={errors}
          onChange={onChange}
        />
        {error ? <FieldError text={error} /> : null}
      </fieldset>
    )
  if (kind === 'array' && kindOf(unwrap(schema.items as Schema)) === 'enum')
    return (
      <fieldset className="workflow-form-field">
        <legend>{label}</legend>
        <Choices schema={unwrap(schema.items as Schema)} value={value} onChange={onChange} />
        {error ? <FieldError text={error} /> : null}
      </fieldset>
    )
  if (kind === 'array')
    return (
      <fieldset className="workflow-form-group">
        <legend>{label}</legend>
        <ArrayItems schema={schema} value={value} path={path} errors={errors} onChange={onChange} />
        {error ? <FieldError text={error} /> : null}
      </fieldset>
    )
  if (kind === 'boolean')
    return (
      <div className="workflow-form-switch">
        <label htmlFor={id}>{label}</label>
        <Switch id={id} checked={value === true} onCheckedChange={onChange} />
        {error ? <FieldError text={error} /> : null}
      </div>
    )
  return (
    <div className="workflow-form-field">
      <label htmlFor={id} className={hideLabel ? 'sr-only' : undefined}>
        {label}
      </label>
      <Control
        id={id}
        kind={kind}
        schema={schema}
        value={value}
        invalid={!!error}
        onChange={onChange}
      />
      {error ? <FieldError text={error} /> : null}
    </div>
  )
}

function Control({
  id,
  kind,
  schema,
  value,
  invalid,
  onChange
}: {
  id: string
  kind: Kind
  schema: Schema
  value: unknown
  invalid: boolean
  onChange: (value: unknown) => void
}): ReactNode {
  const { t } = useTranslation()
  if (kind === 'enum') {
    const options = schema.enum as unknown[]
    const index = options.findIndex((option) => option === value)
    return (
      <Select
        id={id}
        aria-invalid={invalid || undefined}
        value={index < 0 ? '' : String(index)}
        onChange={(event) =>
          onChange(event.target.value === '' ? undefined : options[Number(event.target.value)])
        }
      >
        <option value="">{t('workflows.form.choose')}</option>
        {options.map((option, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: enum options are fixed by the schema
          <option key={i} value={String(i)}>
            {String(option)}
          </option>
        ))}
      </Select>
    )
  }
  if (kind === 'number' || kind === 'integer')
    return (
      <NumberInput
        id={id}
        integer={kind === 'integer'}
        value={value}
        invalid={invalid}
        onChange={onChange}
      />
    )
  if (kind === 'string') {
    const format = schema.format
    const type =
      format === 'email' ? 'email' : format === 'uri' ? 'url' : format === 'date' ? 'date' : 'text'
    if (format === 'date-time')
      return <DateTimeInput id={id} value={value} invalid={invalid} onChange={onChange} />
    const text = typeof value === 'string' ? value : ''
    return (
      <input
        id={id}
        className="router-input"
        type={type}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={invalid || undefined}
        value={text}
        onChange={(event) => onChange(event.target.value === '' ? undefined : event.target.value)}
      />
    )
  }
  return <JsonInput id={id} value={value} invalid={invalid} onChange={onChange} />
}

/** Keeps what the user typed, so "1." or "-" can be typed on the way to a number. */
function NumberInput({
  id,
  integer,
  value,
  invalid,
  onChange
}: {
  id: string
  integer: boolean
  value: unknown
  invalid: boolean
  onChange: (value: unknown) => void
}) {
  const [text, setText] = useState(typeof value === 'number' ? String(value) : '')
  return (
    <input
      id={id}
      className="router-input"
      inputMode={integer ? 'numeric' : 'decimal'}
      autoComplete="off"
      aria-invalid={invalid || undefined}
      value={text}
      onChange={(event) => {
        const next = event.target.value
        setText(next)
        const number = Number(next)
        // Unparsed text stays as text, so the check reports it instead of dropping it.
        onChange(next.trim() === '' ? undefined : Number.isFinite(number) ? number : next)
      }}
    />
  )
}

/** A local date and time, stored as an ISO timestamp. */
function DateTimeInput({
  id,
  value,
  invalid,
  onChange
}: {
  id: string
  value: unknown
  invalid: boolean
  onChange: (value: unknown) => void
}) {
  const local =
    typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? toLocalInput(value) : ''
  return (
    <input
      id={id}
      className="router-input"
      type="datetime-local"
      aria-invalid={invalid || undefined}
      value={local}
      onChange={(event) =>
        onChange(event.target.value ? new Date(event.target.value).toISOString() : undefined)
      }
    />
  )
}

function toLocalInput(iso: string): string {
  const date = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** A part of the schema the form has no control for, edited as JSON. */
function JsonInput({
  id,
  value,
  invalid,
  onChange
}: {
  id: string
  value: unknown
  invalid: boolean
  onChange: (value: unknown) => void
}) {
  const [text, setText] = useState(value === undefined ? '' : JSON.stringify(value, null, 2))
  return (
    <textarea
      id={id}
      className="owlto-setting-textarea code"
      rows={3}
      spellCheck={false}
      aria-invalid={invalid || undefined}
      value={text}
      onChange={(event) => {
        const next = event.target.value
        setText(next)
        if (!next.trim()) return onChange(undefined)
        try {
          onChange(JSON.parse(next))
        } catch {
          onChange(next)
        }
      }}
    />
  )
}

function ArrayItems({
  schema,
  value,
  path,
  errors,
  onChange
}: {
  schema: Schema
  value: unknown
  path: string
  errors: Errors
  onChange: (value: unknown) => void
}) {
  const { t } = useTranslation()
  const items = Array.isArray(value) ? value : []
  const itemSchema = unwrap(schema.items as Schema)
  // Rows have no identity of their own; keys follow additions so removing re-mounts the rest.
  const [keys, setKeys] = useState(() => items.map((_, index) => index))
  const [next, setNext] = useState(items.length)
  const rowKeys = keys.length === items.length ? keys : items.map((_, index) => index)
  return (
    <>
      {items.map((item, index) => (
        <div key={rowKeys[index]} className="workflow-form-item">
          <Field
            schema={itemSchema}
            label={t('workflows.form.item', { number: index + 1 })}
            hideLabel={kindOf(itemSchema) !== 'object' && kindOf(itemSchema) !== 'array'}
            value={item}
            path={path ? `${path}.${index}` : String(index)}
            errors={errors}
            onChange={(changed) => {
              const copy = [...items]
              copy[index] = changed
              onChange(copy)
            }}
          />
          <IconButton
            size="sm"
            label={t('workflows.form.remove')}
            tooltip={t('workflows.form.remove')}
            icon={<TrashIcon size={14} />}
            onClick={() => {
              setKeys(rowKeys.filter((_, i) => i !== index))
              onChange(items.filter((_, i) => i !== index))
            }}
          />
        </div>
      ))}
      <Button
        size="sm"
        variant="ghost"
        className="workflow-form-add"
        onClick={() => {
          setKeys([...rowKeys, next])
          setNext(next + 1)
          onChange([...items, initialValue(itemSchema)])
        }}
      >
        <PlusIcon size={14} />
        {t('workflows.form.add')}
      </Button>
    </>
  )
}

/** Several picks from a fixed list: one toggle per choice, kept in the schema's order. */
function Choices({
  schema,
  value,
  onChange
}: {
  schema: Schema
  value: unknown
  onChange: (value: unknown) => void
}) {
  const options = schema.enum as unknown[]
  const picked = Array.isArray(value) ? value : []
  return (
    <div className="workflow-form-choices">
      {options.map((option, index) => {
        const on = picked.includes(option)
        return (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: enum options are fixed by the schema
            key={index}
            type="button"
            className="workflow-form-choice"
            aria-pressed={on}
            onClick={() =>
              onChange(options.filter((o) => (o === option ? !on : picked.includes(o))))
            }
          >
            {String(option)}
          </button>
        )
      })}
    </div>
  )
}

function FieldError({ text }: { text: string }) {
  return (
    <p className="workflow-form-error" role="alert">
      {text}
    </p>
  )
}
