<?php
/**
 * Страница не найдена.
 *
 * @package Office\App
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
				<h1 class="page-title">Страница не найдена</h1>
			</div>
		</header>
		<section class="group">
			<div class="panel empty">
				<p>Такого адреса нет, или проект ушёл в архив.</p>
				<a class="text-link" href="<?php echo esc_url( home_url( '/' ) ); ?>">На главную</a>
			</div>
		</section>
	</div>
</main>
