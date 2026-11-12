<?php
/**
 * Проект или задача в архиве.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;
?>
<main class="main" id="main">
	<div class="page">
		<header class="page-head">
			<div class="page-head__top">
				<?php echo office_nav_toggle(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			</div>
			<div class="page-head__title-row">
				<h1 class="page-title"><?php echo esc_html( $args['title'] ); ?></h1>
			</div>
		</header>
		<section class="group">
			<div class="panel empty">
				<p><?php echo esc_html( $args['data']['kind'] . ' в архиве или внутри архивного. Вернуть можно в разделе «Архив».' ); ?></p>
				<a class="text-link" href="<?php echo esc_url( home_url( '/archive/' ) ); ?>">Открыть архив</a>
			</div>
		</section>
	</div>
</main>
