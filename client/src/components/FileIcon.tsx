import { fileKind, extensionOf, type FileKind } from '../utils'
import { Icon, type IconName } from './Icons'

const KIND_ICON: Record<FileKind, IconName> = {
  image: 'image',
  video: 'video',
  audio: 'audio',
  archive: 'archive',
  pdf: 'pdf',
  doc: 'doc',
  sheet: 'sheet',
  code: 'code',
  other: 'file',
}

interface Props {
  name: string
  mime: string
  size?: number
  sizePx?: number
}

export function FileIcon({ name, mime, size = 40 }: Props) {
  const kind = fileKind(mime, name)
  const ext = extensionOf(name)
  return (
    <div className={`file-icon kind-${kind}`} style={{ width: size, height: size }}>
      <Icon name={KIND_ICON[kind]} size={Math.round(size * 0.48)} />
      {ext && size >= 36 && <span className="file-icon-ext">{ext}</span>}
    </div>
  )
}
