export type HttpErrorBody = {
  error: string;
  code?: string;
};

export type HttpErrorResponses = {
  400: { json: HttpErrorBody };
  401: { json: HttpErrorBody };
  403: { json: HttpErrorBody };
  404: { json: HttpErrorBody };
  409: { json: HttpErrorBody };
  413: { json: HttpErrorBody };
  415: { json: HttpErrorBody };
  500: { json: HttpErrorBody };
  503: { json: HttpErrorBody };
};
