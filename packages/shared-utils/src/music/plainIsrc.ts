/** An ISRC in capitals without dashes; nothing for text that is not one. */
export function plainIsrc(isrc = '') {
    const plain = isrc.replace(/[\s-]/g, '').toUpperCase();

    return /^[A-Z]{2}[\dA-Z]{3}\d{7}$/.test(plain) ? plain : undefined;
}
