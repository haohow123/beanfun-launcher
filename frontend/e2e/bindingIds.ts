import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

const services = join(import.meta.dirname, "../bindings/github.com/haohow123/beanfun-launcher/internal")

function methodsIn(service: string): [string, string][] {
  return readdirSync(join(services, service))
    .filter((file) => file.endsWith("service.js"))
    .flatMap((file) => {
      const source = readFileSync(join(services, service, file), "utf8")
      return [...source.matchAll(/export function (\w+)\([^)]*\) \{\s*return \$Call\.ByID\((\d+)/g)].map(([, method = "", id = ""]): [string, string] => [
        id,
        `${service}.${method}`,
      ])
    })
}

export const methodById = new Map<string, string>(readdirSync(services).flatMap(methodsIn))
