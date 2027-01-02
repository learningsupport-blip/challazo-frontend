import { useRef, useState } from 'react'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Modal from '../ui/Modal'
import modalStyles from '../ui/Modal.module.css'

/**
 * Plays one resource's uploaded video with the browser's own player, like a
 * demo video. `onPlay` runs the first time play is pressed. The play link is
 * short-lived, so if it fails `onReload` can fetch fresh links.
 */
export default function VideoPlayerModal({ resource, onClose, onPlay, onReload }) {
  const played = useRef(false)
  const [failed, setFailed] = useState(false)

  const close = () => {
    played.current = false
    setFailed(false)
    onClose()
  }

  const handlePlay = () => {
    if (played.current) return
    played.current = true
    onPlay?.(resource)
  }

  return (
    <Modal
      open={!!resource}
      onClose={close}
      title={resource?.title || 'Video'}
      className={modalStyles.wide}
    >
      {resource?.video_play_url && !failed && (
        <div className="resource-player">
          <video
            src={resource.video_play_url}
            title={resource.title}
            controls
            playsInline
            preload="metadata"
            onPlay={handlePlay}
            onError={() => setFailed(true)}
          />
        </div>
      )}
      {(failed || (resource && !resource.video_play_url)) && (
        <Alert variant="danger" title="This video could not be played">
          The video link may have expired. Reload the videos and try again.
          {onReload && (
            <div className="alert-action">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  close()
                  onReload()
                }}
              >
                Reload videos
              </Button>
            </div>
          )}
        </Alert>
      )}
    </Modal>
  )
}
