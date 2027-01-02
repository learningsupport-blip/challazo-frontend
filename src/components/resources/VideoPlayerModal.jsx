import Modal from '../ui/Modal'
import modalStyles from '../ui/Modal.module.css'
import { videoEmbedUrl } from '../../utils/videoLink'

/** Plays one resource (YouTube or Google Drive) in a 16:9 frame. */
export default function VideoPlayerModal({ resource, onClose }) {
  const src = resource ? videoEmbedUrl(resource.video_provider, resource.video_id) : null
  return (
    <Modal
      open={!!resource}
      onClose={onClose}
      title={resource?.title || 'Video'}
      className={modalStyles.wide}
    >
      {src && (
        <div className="resource-player">
          <iframe
            src={src}
            title={resource.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        </div>
      )}
      {resource?.video_url && (
        <p className="resource-player__link">
          Video not playing?{' '}
          <a href={resource.video_url} target="_blank" rel="noreferrer">
            Open it in a new tab
          </a>
        </p>
      )}
    </Modal>
  )
}
