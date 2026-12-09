/** Tiny DOM helpers shared by the HTML chapters and the reading panel. */

export const element = (tag, className = '', text = '') =>
{
    const node = document.createElement(tag)
    if(className)
        node.className = className
    if(text !== undefined && text !== null && text !== '')
        node.textContent = text
    return node
}

export const link = (label, url, className = '') =>
{
    const node = element('a', className, label)
    node.href = url
    if(/^https?:/.test(url))
    {
        node.target = '_blank'
        node.rel = 'noopener noreferrer'
    }
    return node
}

export const addText = (parent, tag, className, value) =>
{
    const node = element(tag, className, value)
    parent.append(node)
    return node
}

export const appendTags = (parent, tags, className = 'tile-tags') =>
{
    const list = element('ul', className)
    list.setAttribute('role', 'list')
    list.replaceChildren(...tags.map(tag => element('li', '', tag)))
    parent.append(list)
    return list
}

export const button = (label, className = '', attributes = {}) =>
{
    const node = element('button', className, label)
    node.type = 'button'
    for(const [key, value] of Object.entries(attributes))
        node.setAttribute(key, value)
    return node
}
