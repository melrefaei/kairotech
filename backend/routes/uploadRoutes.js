import path from 'path';
import express from 'express';
import multer from 'multer';
import { protect, admin } from '../middleware/authMiddleware.js';

const router = express.Router();

const storage = multer.diskStorage({
  destination(req, file, cb) {
    cb(null, 'uploads/');
  },
  filename(req, file, cb) {
    cb(
      null,
      `${file.fieldname}-${Date.now()}${path.extname(file.originalname)}`
    );
  },
});

function fileFilter(req, file, cb) {
  const filetypes = /^\.?(jpe?g|png|webp)$/i;
  const mimetypes = /^image\/(jpe?g|png|webp)$/i;

  const extname = filetypes.test(path.extname(file.originalname).toLowerCase());
  const mimetype = mimetypes.test(file.mimetype);

  if (extname && mimetype) {
    cb(null, true);
  } else {
    cb(new Error('Images only!'), false);
  }
}

const upload = multer({ storage, fileFilter, limits: { fileSize: 5 * 1024 * 1024 } });
const uploadSingleImage = upload.single('image');

const blockServerlessDiskUpload = (req, res, next) => {
  if (process.env.VERCEL) {
    return res.status(501).json({
      message: 'Local disk uploads are disabled on Vercel serverless. Configure Cloudinary, S3, or Vercel Blob for production uploads.',
    });
  }
  return next();
};

router.post('/', blockServerlessDiskUpload, protect, admin, (req, res) => {
  uploadSingleImage(req, res, function (err) {
    if (err) {
      return res.status(400).send({ message: err.message });
    }
    if (!req.file) {
      return res.status(400).send({ message: 'No image file provided' });
    }

    res.status(200).send({
      message: 'Image uploaded successfully',
      image: `/${req.file.path.replace(/\\/g, '/')}`,
    });
  });
});

export default router;
