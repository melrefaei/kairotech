import { Link } from 'react-router-dom';
import Rating from './Rating';

const Product = ({ product }) => {
  const isOutOfStock = product.countInStock === 0;
  const isLowStock = product.countInStock > 0 && product.countInStock <= 5;

  return (
    <article className='kt-card'>
      <Link to={`/product/${product._id}`} className='kt-card-media'>
        {isOutOfStock && (
          <span className='kt-badge kt-badge-out'>Out of stock</span>
        )}
        {isLowStock && (
          <span className='kt-badge kt-badge-low'>
            Only {product.countInStock} left
          </span>
        )}
        <img
          src={product.image}
          alt={product.name}
          loading='lazy'
          className='kt-card-img'
        />
      </Link>

      <div className='kt-card-body'>
        {product.brand && (
          <span className='kt-card-brand'>{product.brand}</span>
        )}

        <Link to={`/product/${product._id}`} className='kt-card-title-link'>
          <h3 className='kt-card-title'>{product.name}</h3>
        </Link>

        <div className='kt-card-rating'>
          <Rating
            value={product.rating}
            text={`${product.numReviews} review${product.numReviews === 1 ? '' : 's'}`}
          />
        </div>

        <div className='kt-card-footer'>
          <span className='kt-card-price'>${Number(product.price).toFixed(2)}</span>
          <Link to={`/product/${product._id}`} className='kt-card-cta'>
            View &rarr;
          </Link>
        </div>
      </div>
    </article>
  );
};

export default Product;
