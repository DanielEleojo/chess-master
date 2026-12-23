// The address after "#" is the whole route, so back, forward and reload work.
import { useEffect, useState } from 'react'

const read = () => decodeURIComponent(location.hash.replace(/^#\/?/, ''))
export const go = (route: string): void => {
  location.hash = '/' + route
}
export function useRoute(): string {
  const [route, setRoute] = useState(read)
  useEffect(() => {
    const on = () => (setRoute(read()), scrollTo(0, 0))
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return route
}
