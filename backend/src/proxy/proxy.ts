import http from 'http'
import httpProxy from 'http-proxy'
import { getLatestDeployment } from '../store/store.js'

const proxy = httpProxy.createProxyServer({})
const PROXY_PORT = process.env.PROXY_PORT || 9000;

export function extractRepoNameFromRequest(host: string | undefined) : string | null{
    if (!host) return null
    const parts = host.split('.')[0]
    return parts || null

}

const server = http.createServer(async (req, res) => {
    const repoName = extractRepoNameFromRequest(req.headers.host)

    if (!repoName) {
        res.writeHead(400, { 'Content-Type': 'text/plain' })
        res.end('Bad Request: Missing or invalid host header')
        return
    }

    const deployment = getLatestDeployment(repoName)

    if (!deployment) {
        res.writeHead(404, { 'Content-Type': 'text/plain' })
        res.end(`No running deployment found for repo: ${repoName}`)
        return
    }

    const target = `http://localhost:${deployment.host_port}`
    proxy.web(req,res,{target},(err)=>{
        err && console.error(`Error proxying request to ${target}:`, err)
        if(!res.headersSent){
            res.writeHead(502, { 'Content-Type': 'text/plain' })
            res.end('Bad Gateway: Error proxying request')
        }
    })
})

server.listen(PROXY_PORT,()=>{
    console.log(`Proxy server listening on port ${PROXY_PORT}`)
})