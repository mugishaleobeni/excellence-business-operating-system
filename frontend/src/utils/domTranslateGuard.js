/**
 * Guards React's DOM reconciliation against third-party DOM mutators such as
 * Chrome/Edge Google Translate or browser extensions that wrap text nodes inside
 * <font> elements, which otherwise triggers:
 *   NotFoundError: Failed to execute 'insertBefore'/'removeChild' on 'Node'
 *
 * Uses the standard React-safe guard pattern (facebook/react#11538).
 */
export function installDomTranslateGuard(NodeCtor = typeof Node === 'function' ? Node : null) {
  if (!NodeCtor || !NodeCtor.prototype) return false
  const proto = NodeCtor.prototype
  if (proto.__exbosTranslateGuardInstalled) return true

  const originalRemoveChild = proto.removeChild
  const originalInsertBefore = proto.insertBefore

  if (typeof originalRemoveChild === 'function') {
    proto.removeChild = function guardedRemoveChild(child) {
      if (child && child.parentNode !== this) {
        return child
      }
      return originalRemoveChild.call(this, child)
    }
  }

  if (typeof originalInsertBefore === 'function') {
    proto.insertBefore = function guardedInsertBefore(newNode, referenceNode) {
      if (referenceNode && referenceNode.parentNode !== this) {
        // If Google Translate wrapped referenceNode in <font> inside `this`,
        // climb to the direct child wrapper so React still inserts in the right slot.
        let cursor = referenceNode.parentNode
        while (cursor && cursor.parentNode !== this) {
          cursor = cursor.parentNode
        }
        if (cursor && cursor.parentNode === this) {
          return originalInsertBefore.call(this, newNode, cursor)
        }
        return newNode
      }
      return originalInsertBefore.call(this, newNode, referenceNode)
    }
  }

  proto.__exbosTranslateGuardInstalled = true
  return true
}

