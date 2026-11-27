/**
 * Which characters (by entity id) are currently drawn as their Bloxity avatar, so the
 * blocky stand-in (Characters.jsx) skips them. Written by Avatars.jsx once an avatar has
 * loaded, cleared when it goes.
 */
export const avatarShown = new Set()

/** What your own avatar was last assembled wearing (see equippedKey), once it has been. */
export const selfDressed = { key: undefined }
/** A stable key for an equipped set (null: the base body). */
export const equippedKey = (equipped) => (equipped ? JSON.stringify(equipped) : 'base')
