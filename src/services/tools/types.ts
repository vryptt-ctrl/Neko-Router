export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface WebSearchResponse {
  provider: string;
  query: string;
  results: WebSearchResult[];
  count: number;
}

export interface WebFetchResult {
  url: string;
  contentType: string;
  title?: string;
  content: string;
  truncated: boolean;
}
