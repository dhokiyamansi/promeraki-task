import { Request, Response, Router } from 'express';
import { parseBody, toDto, validateBody } from '../validate';
import { AddStockDto, CreatePartDto, ListPartsQueryDto } from './part.dto';
import { Part } from './part.model';
import { toCreatePartDto } from './part.registry';
import { PartService } from './part.service';

type PartRequest = Request<{ partId: string }>;

/** HTTP only: read the validated input, call the service, send the response. */
export class PartController {
  constructor(private readonly service: PartService) {}

  routes(): Router {
    const router = Router();
    router.post('/', parseBody(toCreatePartDto), this.create);
    router.get('/', this.list); // extra, to browse the catalogue
    router.get('/:partId', this.findById); // extra, to check stock levels
    router.post('/:partId', validateBody(AddStockDto), this.addStock);
    return router;
  }

  create = async (req: Request, res: Response): Promise<void> => {
    const part = await this.service.create(req.body as CreatePartDto);
    res.status(201).json(part.toJSON());
  };

  /** Express 5 makes `req.query` read-only, so the query DTO is built here, not in middleware. */
  list = async (req: Request, res: Response): Promise<void> => {
    const { limit, offset } = await toDto(ListPartsQueryDto, req.query);
    const { parts, total } = await this.service.list(limit, offset);
    res.json({ items: parts.map(withStock), total, limit, offset });
  };

  findById = async (req: PartRequest, res: Response): Promise<void> => {
    const part = await this.service.findById(req.params.partId);
    res.json(withStock(part));
  };

  addStock = async (req: PartRequest, res: Response): Promise<void> => {
    const { quantity } = req.body as AddStockDto;
    await this.service.addStock(req.params.partId, quantity);
    res.json({ status: 'SUCCESS' });
  };
}

/** The spec's part JSON plus the current stock, for the read endpoints. */
function withStock(part: Part) {
  return { ...part.toJSON(), quantity: part.quantity };
}
