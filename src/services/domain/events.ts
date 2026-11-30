type Listener = () => void;

const listeners = new Set<Listener>();

export function subscribeDomainChanges(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifyDomainChanged(): void {
  listeners.forEach((listener) => listener());
}
