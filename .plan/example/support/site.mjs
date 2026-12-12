import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

export function site(fault) {
  return createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    response.end(`<!doctype html><title>Library</title>
      <form><label>Title <input name="q"></label><button>Search</button></form>
      <a href="${fault === 'clear' ? '?q=Atlas' : '/'}">Clear</a>
      <h1></h1><ul></ul>
      <script>
      let q = new URLSearchParams(location.search).get('q') || ''
      ${fault === 'bookmark' ? `if (q.includes('+')) {
        if (sessionStorage.getItem('seen')) q = 'C Guide'
        sessionStorage.setItem('seen', 'yes')
      }` : ''}
      document.querySelector('input').value = q
      document.querySelector('h1').textContent = q ? 'Results for ' + q : 'All titles'
      for (const title of ['Atlas', 'C++ & Me', 'C Guide']) {
        if (title.includes(q)) {
          const item = document.createElement('li')
          item.textContent = title
          document.querySelector('ul').append(item)
        }
      }
      ${fault === 'encoding' ? `document.querySelector('form').onsubmit = event => {
        event.preventDefault()
        location.search = '?q=' + document.querySelector('input').value
      }` : ''}
      </script>`)
  })
}
if (pathToFileURL(process.argv[1]).href === import.meta.url)
  site().listen(43827, '127.0.0.1')
