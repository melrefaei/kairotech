import { Link } from 'react-router-dom';
import { Carousel } from 'react-bootstrap';
import Message from './Message';
import { useGetTopProductsQuery } from '../slices/productsApiSlice';

const ProductCarousel = () => {
  const { data: products, isLoading, error } = useGetTopProductsQuery();

  if (isLoading) return null;
  if (error) {
    return (
      <Message variant='danger'>
        {error?.data?.message || error.error}
      </Message>
    );
  }
  if (!products || products.length === 0) return null;

  return (
    <section className='kt-hero-wrap' aria-label='Featured products'>
      <Carousel
        pause='hover'
        interval={5500}
        className='kt-hero-carousel'
        indicators={products.length > 1}
        controls={products.length > 1}
      >
        {products.map((product) => (
          <Carousel.Item key={product._id}>
            <div className='kt-hero-slide'>
              <div className='kt-hero-copy'>
                <span className='kt-hero-eyebrow'>
                  Featured {product.brand ? `· ${product.brand}` : 'Pick'}
                </span>
                <h2 className='kt-hero-title'>{product.name}</h2>
                {product.description && (
                  <p className='kt-hero-desc'>{product.description}</p>
                )}
                <div className='kt-hero-actions'>
                  <Link
                    to={`/product/${product._id}`}
                    className='kt-btn-primary'
                  >
                    Shop Now &rarr;
                  </Link>
                  <span className='kt-hero-price'>
                    ${Number(product.price).toFixed(2)}
                  </span>
                </div>
              </div>

              <Link
                to={`/product/${product._id}`}
                className='kt-hero-media'
                tabIndex={-1}
              >
                <img
                  src={product.image}
                  alt={product.name}
                  className='kt-hero-img'
                />
              </Link>
            </div>
          </Carousel.Item>
        ))}
      </Carousel>
    </section>
  );
};

export default ProductCarousel;
