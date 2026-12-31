import { Router } from 'express';
import * as orgService from '../services/organization.service';
import { asyncHandler } from '../utils/asyncHandler';

export const organizationRouter = Router();

organizationRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const organizations = await orgService.listPublicOrganizations();
    res.json({ items: organizations });
  })
);
