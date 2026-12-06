interface ApiRequest {
  body: unknown
  params: Record<string, string>
}

interface ApiResponse {
  json(data: unknown): void
  status(code: number): ApiResponse
  sendStatus(code: number): void
  end(): void
}

type Handler = (request: ApiRequest, response: ApiResponse) => Promise<void>
type RouteRegistration = (path: string, handler: Handler) => void

export interface ApiRouter {
  get: RouteRegistration
  post: RouteRegistration
  put: RouteRegistration
  patch: RouteRegistration
  delete: RouteRegistration
}
