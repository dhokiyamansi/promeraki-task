import { Request, Response, Router } from 'express';
import { validateBody } from '../validate';
import { AddStockDto, CreatePartDto } from './part.dto';
import { PartService } from './part.service';

type PartRequest = Request<{ partId: string }>;

/** HTTP only: read the validated input, call the service, send the response. */
export class PartController {
  constructor(private readonly service: PartService) {}

  routes(): Router {
    const router = Router();
    router.post('/', validateBody(CreatePartDto), this.create);
    router.get('/:partId', this.findById); // extra, to check stock levels
    router.post('/:partId', validateBody(AddStockDto), this.addStock);
    return router;
  }

  create = async (req: Request, res: Response): Promise<void> => {
    const part = await this.service.create(req.body as CreatePartDto);
    res.status(201).json(part.toJSON());
  };

  findById = async (req: PartRequest, res: Response): Promise<void> => {
    const part = await this.service.findById(req.params.partId);
    res.json({ ...part.toJSON(), quantity: part.quantity });
  };

  addStock = async (req: PartRequest, res: Response): Promise<void> => {
    const { quantity } = req.body as AddStockDto;
    await this.service.addStock(req.params.partId, quantity);
    res.json({ status: 'SUCCESS' });
  };
}
